# Gote-named entry point; keep the installed protocol compatible with older versions.
[CmdletBinding(SupportsShouldProcess)]
param(
    [Alias('LeetNotePath')][string]$GotePath,
    [switch]$Uninstall
)

$arguments = @{}
if ($PSBoundParameters.ContainsKey('GotePath')) { $arguments.LeetNotePath = $GotePath }
if ($Uninstall) { $arguments.Uninstall = $true }
if ($PSBoundParameters.ContainsKey('WhatIf')) { $arguments.WhatIf = $PSBoundParameters['WhatIf'] }
if ($PSBoundParameters.ContainsKey('Confirm')) { $arguments.Confirm = $PSBoundParameters['Confirm'] }
& (Join-Path $PSScriptRoot 'install-leetnote-launcher.ps1') @arguments
