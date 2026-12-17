/**
 * WikiTree Publisher: Publisher startup and sign-in
 *
 * Handles WikiTree sign-in and sign-out, restores the saved session, and
 * starts the book-building interface once a member is signed in.
 *
 * Copyright © 2026 Steve Harris - https://github.com/harrislineage
 * SPDX-License-Identifier: Apache-2.0
 */

'use strict';

{
  const {
    confirmLogin,
    loginURL,
    request
  } = api;
  const {
    startPublisher
  } = main;

  const t = (key, fallback, params = {}) => window.PublisherI18n?.t(key, params, fallback) ?? fallback.replace(/\{(\w+)\}/g, (match, name) => params[name] ?? match);

  const byId = id => document.getElementById(id);
  const account = byId('account');
  const signIn = byId('sign-in');
  const signOut = byId('sign-out');
  const startupError = byId('startup-error');

  const storageKey = 'WikiTreePublisher.session:' +
    location.pathname.replace(/index\.html$/, '');

  const current = new URL(location.href);
  const authcode = current.searchParams.get('authcode');
  const returnURL = new URL(current.pathname, current.origin).href;

  signIn.href = loginURL(returnURL);
  signOut.href = loginURL(returnURL, true);

  function readSession() {
    try {
      return JSON.parse(sessionStorage.getItem(storageKey) || 'null');
    } catch {
      return null;
    }
  }

  function writeSession(value) {
    try {
      if (value) {
        sessionStorage.setItem(storageKey, JSON.stringify(value));
      } else {
        sessionStorage.removeItem(storageKey);
      }
    } catch { }
  }

  function message(text) {
    startupError.textContent = text;
    startupError.hidden = !text;
  }

  function renderSession(session) {
    account.textContent = session ?
      t('startup.signedInAs', 'Signed in as {name}.', {
        name: session.name
      }) :
      t('ui.signInPrompt', 'Log in to use the profiles your WikiTree account can access.');

    signIn.hidden = Boolean(session);
    signOut.hidden = !session;

    if (!session) byId('book-form').hidden = true;
  }

  let signingOut = false;

  signOut.addEventListener('click', async event => {
    event.preventDefault();

    if (signingOut) return;

    signingOut = true;
    message('');
    account.textContent = t('startup.signingOut', 'Signing out\u2026');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);

    try {
      const result = await request(
        'clientLogin', {
        doLogout: '1'
      },
        controller.signal
      );

      if (String(result?.status).toLowerCase() !== 'ok') {
        throw new Error('WikiTree did not confirm logout.');
      }

      writeSession(null);
      location.replace(returnURL);

    } catch (error) {
      renderSession(readSession());
      message(t('startup.logoutFailed', 'Could not complete WikiTree logout. Please try again.'));
      console.error('Publisher logout failed:', error);

    } finally {
      clearTimeout(timer);
      signingOut = false;
    }
  });

  async function restore() {
    if (authcode) {
      current.searchParams.delete('authcode');
      history.replaceState(null, '', current.href);
    }

    const saved = readSession();

    if (!authcode && (!saved?.id || !saved?.name)) {
      return null;
    }

    account.textContent = authcode ?
      t('startup.confirmingSignIn', 'Confirming WikiTree sign-in\u2026') :
      t('startup.checkingSignIn', 'Checking WikiTree sign-in\u2026');

    signIn.hidden = true;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);

    try {
      if (authcode) {
        const result = await confirmLogin({
          authcode
        },
          controller.signal
        );

        if (!result) {
          message(t('startup.signInNotConfirmed', 'WikiTree could not confirm this sign-in. Please log in again.'));
        }

        return result;
      }

      const verified = await confirmLogin({
        uid: saved.id
      },
        controller.signal
      );

      return verified ? saved : null;

    } finally {
      clearTimeout(timer);
    }
  }

  async function start() {
    let session;

    try {
      session = await restore();

    } catch (error) {
      console.error('Publisher authentication failed:', error);
      renderSession(null);
      message(t('startup.authenticationFailed', 'Could not check WikiTree sign-in: {error}. Reload to retry.', {
        error: error.message
      }));
      return;
    }

    writeSession(session);
    renderSession(session);

    if (!session) return;

    byId('status').textContent = t('startup.openingBookForm', 'Opening the book form\u2026');

    try {
      startPublisher(session, () => {
        writeSession(null);
        renderSession(null);
      });

    } catch (error) {
      console.error('Publisher form startup failed:', error);
      message(t('startup.formInitializationFailed', 'Book form initialization failed: {error}', {
        error: error.message
      }));

    } finally {
      byId('status').textContent = '';
    }
  }

  window.PublisherStartupReady = true;

  void start();
}