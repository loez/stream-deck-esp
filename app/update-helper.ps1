# Ajudante da atualizacao no Windows (arquivo so em ASCII; as linhas de comentario saem antes de codificar).
# Espera o app fechar, guarda a pasta atual, poe a nova no lugar (se falhar, devolve a antiga) e reabre. Nada e apagado aqui.
# Nenhum caminho e colado no script: tudo vem do plano (JSON) apontado por SDESP_PLAN.
$ErrorActionPreference = 'Stop'
$plan = [IO.File]::ReadAllText($env:SDESP_PLAN) | ConvertFrom-Json
# so um ajudante segue: criar o arquivo falha se outro ja o criou
try { [IO.File]::Open($plan.started, 'CreateNew').Close() } catch { exit }
function Note($ok, $err) { try { [IO.File]::WriteAllText($plan.result, (@{ ok = $ok; error = $err } | ConvertTo-Json -Compress)) } catch {} }
# Antivirus e processos saindo seguram a pasta por instantes: tenta de novo. Directory.Move e atomico (ou move tudo, ou nada).
function Move-Dir($from, $to) {
  for ($i = 0; ; $i++) {
    try { [IO.Directory]::Move($from, $to); return } catch { if ($i -ge 60) { throw }; Start-Sleep -Milliseconds 500 }
  }
}
for ($i = 0; Get-Process -Id $plan.pid -ErrorAction SilentlyContinue; $i++) {
  if ($i -ge 450) { Note $false 'app did not quit'; exit }
  Start-Sleep -Milliseconds 200
}
Start-Sleep -Milliseconds 800
try {
  if (-not (Test-Path -LiteralPath $plan.next -PathType Container)) { throw 'new version is missing' }
  Move-Dir $plan.target $plan.old
  try { Move-Dir $plan.next $plan.target }
  catch { Move-Dir $plan.old $plan.target; throw }
  Note $true $null
} catch { Note $false "$_" }
if ($plan.relaunch) {
  $env:ELECTRON_RUN_AS_NODE = $null
  $env:SDESP_PLAN = $null
  $exe = Join-Path $plan.target 'Stream Deck ESP.exe'
  $list = @($plan.relaunch.args | Where-Object { $_ } | ForEach-Object { '"' + $_ + '"' })
  try {
    if ($list.Count) { Start-Process -FilePath $exe -ArgumentList $list -WorkingDirectory $env:USERPROFILE }
    else { Start-Process -FilePath $exe -WorkingDirectory $env:USERPROFILE }
  } catch { Note $false "$_" }
}
