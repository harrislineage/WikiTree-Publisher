param(
    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string]$Message
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Invoke-Git {
    & git @args
    if ($LASTEXITCODE -ne 0) {
        throw "Git command failed: $args"
    }
}

$encoding = [System.Text.UTF8Encoding]::new($false)
$indexPath = Join-Path $PSScriptRoot "index.html"
$html = [System.IO.File]::ReadAllText($indexPath)

$versionPath = Join-Path $PSScriptRoot "version.md"

if (-not (Test-Path -LiteralPath $versionPath -PathType Leaf)) {
    throw "Missing version.md."
}

$versionMarkdown = [System.IO.File]::ReadAllText($versionPath)

$versionMatch = [regex]::Match(
    $versionMarkdown,
    '(?m)^##[ \t]+(\d+\.\d+\.\d+)\b'
)

if (-not $versionMatch.Success) {
    throw "Could not identify the current version in version.md."
}

$version = $versionMatch.Groups[1].Value

$history = [System.Collections.Generic.List[string]]::new()
$listOpen = $false
$firstVersion = $true

function Convert-VersionText {
    param([string]$Text)

    $encoded = [System.Net.WebUtility]::HtmlEncode($Text)

    return [regex]::Replace(
        $encoded,
        '\[([^\]]+)\]\((https?://[^)\s]+)\)',
        '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
    )
}

foreach ($line in ($versionMarkdown -split '\r?\n')) {
    $line = $line.Trim()

    if ($line -match '^##\s+(.+)$') {
        $heading = $Matches[1]

        if ($listOpen) {
            $history.Add('      </ul>')
            $listOpen = $false
        }

        if (-not $firstVersion) {
            $history.Add('')
            $history.Add('      <hr>')
            $history.Add('')
        }

        $heading = Convert-VersionText $heading

        $history.Add(
            '      <h3 class="h5">' + $heading + '</h3>'
        )

        $firstVersion = $false

    }
    elseif ($line -match '^-\s+(.+)$') {
        $item = Convert-VersionText $Matches[1]

        if ($firstVersion) {
            throw "Version history contains an entry before a version heading."
        }

        if (-not $listOpen) {
            $history.Add('      <ul>')
            $listOpen = $true
        }

        $history.Add('        <li>' + $item + '</li>')

    }
    elseif ($line -ne '' -and $line -notmatch '^#\s+') {
        throw "Unsupported version.md content: $line"
    }
}

if ($listOpen) {
    $history.Add('      </ul>')
}

$historyPattern = [regex]::new(
    '(?s)(<!-- VERSION-HISTORY-START -->).*?(<!-- VERSION-HISTORY-END -->)'
)

$versionPattern = [regex]::new(
    '(?s)(<!-- VERSION-NUMBER-START -->).*?(<!-- VERSION-NUMBER-END -->)'
)

if ($historyPattern.Matches($html).Count -ne 1) {
    throw "Could not identify the version history markers."
}

if ($versionPattern.Matches($html).Count -ne 1) {
    throw "Could not identify the version number markers."
}

$historyHtml = $history -join "`n"

$html = $historyPattern.Replace(
    $html,
    [System.Text.RegularExpressions.MatchEvaluator] {
        param($match)

        $match.Groups[1].Value +
        "`n" +
        $historyHtml +
        "`n      " +
        $match.Groups[2].Value
    },
    1
)

$html = $versionPattern.Replace(
    $html,
    [System.Text.RegularExpressions.MatchEvaluator] {
        param($match)

        $match.Groups[1].Value +
        "v$version" +
        $match.Groups[2].Value
    },
    1
)

Write-Host "`nVersion: $version" -ForegroundColor Cyan
Write-Host "Version history generated from version.md." -ForegroundColor Green

$manifestPattern = '(?s)(const scripts\s*=\s*)(\[.*?\])(\s*;)'
$cdnPattern = "(const cdnBase\s*=\s*')[^']+(')"

$manifestRegex = [regex]::new($manifestPattern)
$cdnRegex = [regex]::new($cdnPattern)

if ($manifestRegex.Matches($html).Count -ne 1) {
    throw "Could not identify the script manifest."
}

if ($cdnRegex.Matches($html).Count -ne 1) {
    throw "Could not identify the CDN reference."
}

$scripts = @(
    $manifestRegex.Match($html).Groups[2].Value |
    ConvertFrom-Json
)

if ($scripts.Count -eq 0) {
    throw "Script manifest is empty."
}

$branch = (Invoke-Git branch --show-current).Trim()

if ($branch -ne "main") {
    throw "Releases must be performed from main."
}

Write-Host "`nValidating JavaScript..." -ForegroundColor Cyan

foreach ($entry in $scripts) {
    if (-not (Test-Path -LiteralPath $entry.path -PathType Leaf)) {
        throw "Missing script: $($entry.path)"
    }

    & node --check $entry.path

    if ($LASTEXITCODE -ne 0) {
        throw "Syntax validation failed: $($entry.path)"
    }

    Write-Host "PASS: $($entry.path)" -ForegroundColor Green
}

Write-Host "`nPending changes:" -ForegroundColor Cyan
Invoke-Git status --short

$confirmation = Read-Host "Commit and push these changes? (Y/N)"

if ($confirmation -ne "Y") {
    Write-Host "Release cancelled."
    return
}

Invoke-Git add -A

& git diff --cached --quiet
$diffStatus = $LASTEXITCODE

if ($diffStatus -eq 1) {
    Invoke-Git commit -m $Message
}
elseif ($diffStatus -ne 0) {
    throw "Unable to inspect staged changes."
}

Invoke-Git push origin main

$commit = (Invoke-Git rev-parse HEAD).Trim()
$base = "https://cdn.jsdelivr.net/gh/harrislineage/WikiTree-Publisher@$commit"

Write-Host "`nVerifying CDN files..." -ForegroundColor Cyan
Write-Host "Commit: $commit"

$runtimeFiles = @(
    Invoke-Git ls-files -- css js vendor
)

if ($runtimeFiles.Count -eq 0) {
    throw "No runtime assets found."
}

foreach ($entry in $scripts) {
    if ($entry.path -notin $runtimeFiles) {
        throw "Startup script missing from runtime assets: $($entry.path)"
    }
}

foreach ($requiredAsset in @(
    "css/fonts.css",
    "vendor/pdfjs-worker.js"
)) {
    if ($requiredAsset -notin $runtimeFiles) {
        throw "Required runtime asset missing: $requiredAsset"
    }
}

Write-Host "Runtime assets to verify: $($runtimeFiles.Count)"

$temp = [System.IO.Path]::GetTempFileName()
$sha = [System.Security.Cryptography.SHA384]::Create()
$assetHashes = @{}

try {
    foreach ($file in $runtimeFiles) {
        $localPath = Join-Path $PSScriptRoot $file

        if (-not (Test-Path -LiteralPath $localPath -PathType Leaf)) {
            throw "Missing runtime asset: $file"
        }

        $localBytes = [System.IO.File]::ReadAllBytes($localPath)
        $localHash = [Convert]::ToBase64String(
            $sha.ComputeHash($localBytes)
        )

        $verified = $false

        for ($attempt = 1; $attempt -le 5; $attempt++) {
            try {
                Invoke-WebRequest `
                    -Uri "$base/$file" `
                    -OutFile $temp `
                    -UseBasicParsing `
                    -TimeoutSec 30

                $remoteBytes = [System.IO.File]::ReadAllBytes($temp)
                $remoteHash = [Convert]::ToBase64String(
                    $sha.ComputeHash($remoteBytes)
                )

                if ($localHash -eq $remoteHash) {
                    $verified = $true
                    break
                }

                Write-Warning "Byte mismatch: $file"
            }
            catch {
                Write-Warning "CDN request failed: $file"
            }

            if ($attempt -lt 5) {
                Start-Sleep -Seconds 5
            }
        }

        if (-not $verified) {
            throw "CDN verification failed: $file. Do not deploy."
        }

        $assetHashes[$file] = "sha384-$localHash"

        Write-Host "PASS: $file" -ForegroundColor Green
    }
}
finally {
    $sha.Dispose()
    Remove-Item -LiteralPath $temp -Force
}

$entries = @(
    foreach ($entry in $scripts) {
        [ordered]@{
            path      = $entry.path
            integrity = $assetHashes[$entry.path]
        }
    }
)

$manifest = ConvertTo-Json -InputObject $entries -Depth 4

$updated = $cdnRegex.Replace(
    $html,
    [System.Text.RegularExpressions.MatchEvaluator] {
        param($match)
        $match.Groups[1].Value + $base + $match.Groups[2].Value
    },
    1
)

$updated = $manifestRegex.Replace(
    $updated,
    [System.Text.RegularExpressions.MatchEvaluator] {
        param($match)
        $match.Groups[1].Value + $manifest + $match.Groups[3].Value
    },
    1
)

$loader = [regex]::Match(
    $updated,
    '(?s)<script>\s*(\(async function \(\) \{.*?</script>)'
)

if (-not $loader.Success) {
    throw "Could not identify the updated loader."
}

$tempJS = Join-Path ([System.IO.Path]::GetTempPath()) (
    "publisher-release-" + [guid]::NewGuid().ToString("N") + ".js"
)

try {
    $javascript = $loader.Groups[1].Value -replace '</script>$', ''

    [System.IO.File]::WriteAllText(
        $tempJS,
        $javascript,
        $encoding
    )

    & node --check $tempJS

    if ($LASTEXITCODE -ne 0) {
        throw "Updated loader failed syntax validation."
    }
}
finally {
    Remove-Item -LiteralPath $tempJS -Force
}

[System.IO.File]::WriteAllText(
    $indexPath,
    $updated,
    $encoding
)

Invoke-Git add -- index.html

& git diff --cached --quiet
$diffStatus = $LASTEXITCODE

if ($diffStatus -eq 1) {
    Invoke-Git commit -m "Synchronize CDN release and integrity hashes"
    Invoke-Git push origin main
}
elseif ($diffStatus -ne 0) {
    throw "Unable to inspect loader changes."
}

Write-Host "`nRELEASE COMPLETE" -ForegroundColor Green
Write-Host "CDN commit: $commit"
Write-Host "All $($runtimeFiles.Count) runtime assets verified."
Write-Host "Loader integrity hashes synchronized."
Write-Host "GitHub repository updated."

$deployPath = Join-Path $PSScriptRoot "deploy.ps1"

if (Test-Path -LiteralPath $deployPath) {
    $confirmation = Read-Host "`nDeploy to Apps Server now? (Y/N)"

    if ($confirmation -eq "Y") {
        & powershell.exe -NoProfile -File $deployPath

        if ($LASTEXITCODE -ne 0) {
            throw "GitHub release succeeded, but SFTP deployment failed."
        }

        Write-Host "`nRELEASE AND DEPLOYMENT COMPLETE" -ForegroundColor Green
    }
    else {
        Write-Host "Deployment skipped." -ForegroundColor Yellow
    }
}
else {
    Write-Host "`nLocal deployment script not found."
    Write-Host "Deploy application files manually."
    Write-Host "Upload index.html last."
}

Invoke-Git status --short