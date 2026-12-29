# Sample only the Chromium process tree launched by the synthetic duration test.
param(
  [Parameter(Mandatory)] [int]$BrowserId,
  [Parameter(Mandatory)] [string]$OutputFile,
  [ValidateRange(5,300)] [int]$Seconds = 30
)
$ErrorActionPreference = 'Stop'
if (Test-Path -LiteralPath $OutputFile) { throw 'Use a fresh output file.' }
$browser = Get-CimInstance Win32_Process -Filter "ProcessId=$BrowserId"
$driver = Get-CimInstance Win32_Process -Filter "ProcessId=$($browser.ParentProcessId)"
$test = Get-CimInstance Win32_Process -Filter "ProcessId=$($driver.ParentProcessId)"
if ($browser.Name -ne 'chrome-headless-shell.exe' -or
    $browser.CommandLine -notmatch 'remote-debugging-pipe' -or
    $driver.Name -ne 'node.exe' -or $test.Name -ne 'python.exe' -or
    $test.CommandLine -notmatch 'tests[\\/]browser[\\/]continuity.py.*--only-soak') {
  throw 'Expected the headless Chromium process for continuity.py --only-soak.'
}
$start = $browser.CreationDate
while ($true) {
  $tree = Get-CimInstance Win32_Process -Filter "Name='chrome-headless-shell.exe' AND (ParentProcessId=$BrowserId OR ProcessId=$BrowserId)"
  $main = $tree | Where-Object ProcessId -eq $BrowserId
  if (!$main -or $main.CreationDate -ne $start) { break }
  $sample = [ordered]@{
    elapsed = [math]::Round(((Get-Date) - $start).TotalSeconds, 3)
    utc = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    processes = $tree.Count
    mainResidentBytes = [long]$main.WorkingSetSize
    mainPrivateBytes = [long]$main.PrivatePageCount
    sumPrivateBytes = [long]($tree | Measure-Object PrivatePageCount -Sum).Sum
    sumResidentBytes = [long]($tree | Measure-Object WorkingSetSize -Sum).Sum
  }
  $sample | ConvertTo-Json -Compress | Add-Content -Encoding utf8 -LiteralPath $OutputFile
  Start-Sleep -Seconds $Seconds
}
