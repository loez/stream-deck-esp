# Toca um arquivo de som no Windows com System.Windows.Media.MediaPlayer (WPF, já vem no Windows) e termina quando o som acaba.
# O plugin encerra este processo para parar o som. Os valores chegam como argumentos de -File (texto literal).
param(
  [Parameter(Mandatory = $true)][string]$Sound,
  [int]$Volume = 100,
  [switch]$Loop
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationCore, WindowsBase

$script:code = 0
$script:opened = $false
$dispatcher = [System.Windows.Threading.Dispatcher]::CurrentDispatcher
$player = New-Object System.Windows.Media.MediaPlayer

$player.add_MediaOpened({ $script:opened = $true })
$player.add_MediaEnded({
    if ($Loop) { $player.Position = [TimeSpan]::Zero; $player.Play() }
    else { $dispatcher.InvokeShutdown() }
  })
$player.add_MediaFailed({
    param($s, $e)
    [Console]::Error.WriteLine($e.ErrorException.Message)
    $script:code = 1
    $dispatcher.InvokeShutdown()
  })

# Sem MediaOpened nem MediaFailed (ex.: Windows sem os recursos de mídia): não fica pendurado.
$watch = New-Object System.Windows.Threading.DispatcherTimer
$watch.Interval = [TimeSpan]::FromSeconds(10)
$watch.add_Tick({
    $watch.Stop()
    if (-not $script:opened) { [Console]::Error.WriteLine('o som nao abriu'); $script:code = 2; $dispatcher.InvokeShutdown() }
  })

$player.Open([Uri]::new($Sound))
$player.Volume = [Math]::Max(0, [Math]::Min(100, $Volume)) / 100.0
$player.Play()
$watch.Start()
[System.Windows.Threading.Dispatcher]::Run()
$player.Close()
exit $script:code
