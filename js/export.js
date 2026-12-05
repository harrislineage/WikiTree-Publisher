(function () {
    'use strict';

    function exportBook(book) {
        const pdf = window.PublisherPDF;
        const word = window.PublisherWord;

        const plan = Promise.resolve().then(
            () => pdf.makePlan(book)
        );

        return [
            plan.then(layout => pdf.asPDF(book, layout)),
            plan.then(layout => word.asWord(book, layout))
        ];
    }

    window.PublisherExport = { exportBook };
})();