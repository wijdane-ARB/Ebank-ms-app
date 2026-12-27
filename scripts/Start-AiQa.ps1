param([ValidateSet('Validate','Build','Start','Stop')][string]$Action='Validate', [Parameter(Mandatory=$true)][string]$EnvFile)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$qa='ebank-spring-ai-qa'
$envFile=(Resolve-Path -LiteralPath $EnvFile).Path
if($envFile.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Keep private QA configuration outside the Git repository.'}
$dc=@('-p',$qa,'--env-file',$envFile,'-f',"$root\docker-compose.yml",'-f',"$root\compose.hardening.yml",'-f',"$root\compose.qa.yml",'-f',"$root\compose.ai.yml",'-f',"$root\compose.ai.qa.yml")
$saved=@{}
try{
  # No environment inherited from other projects (private credentials must come only from the selected QA file).
  foreach($e in @(Get-ChildItem Env: | Where-Object {$_.Name -like 'EBANK_*' -or $_.Name -like 'MCP_*' -or $_.Name -like 'TELEGRAM_*' -or $_.Name -like 'COMPOSE_*'})){
    $saved[$e.Name]=$e.Value;[Environment]::SetEnvironmentVariable($e.Name,$null,'Process')
  }
  $raw=docker compose @dc config --format json 2>$null | Out-String
  if($LASTEXITCODE){throw 'Compose validation failed'}
  $c=$raw|ConvertFrom-Json
  if($c.name -ne $qa -or @($c.services.PSObject.Properties).Count -ne 15){throw 'Unexpected QA project/service count'}
  foreach($v in $c.volumes.PSObject.Properties){if($v.Value.name -ne "$($qa)_$($v.Name)" -or $v.Value.external){throw 'Unexpected volume mapping'}}
  if(@($c.volumes.PSObject.Properties).Count -ne 6){throw 'Unexpected durable volume count'}
  if($c.services.angular.ports[0].published -ne '14500' -or $c.services.angular.ports[0].host_ip -ne '127.0.0.1' -or $c.services.keycloak.ports[0].published -ne '28500' -or $c.services.keycloak.ports[0].host_ip -ne '127.0.0.1'){throw 'Expected only QA loopback ports 14500 / 28500'}
  if($c.services.'ai-agent-service'.ports -or $c.services.'mcp-server'.ports -or $c.services.'postgres'.ports -or $c.services.kafka.ports){throw 'Internal service unexpectedly published'}
  if($c.services.'telegram-bot'.environment.TELEGRAM_BOT_TOKEN -or $c.services.'ai-agent-service'.environment.EBANK_OPENAI_KEY -or $c.services.'ai-agent-service'.environment.EBANK_AI_EXTERNAL_AUTHORIZED -ne 'false'){throw 'External identity or paid provider in QA'}
  if($c.services.'ai-agent-service'.environment.EBANK_ISSUER -ne 'http://localhost:28500/realms/ebank-realm'){throw 'Wrong QA issuer'}
  $e=$c.services.'ai-agent-service'.environment; $m=$c.services.'mcp-server'.environment; $b=$c.services.'telegram-bot'.environment
  $keys=@($e.MCP_AI_SECRET,$e.MCP_AI_CONFIRM_SECRET,$e.EBANK_AI_BOT_KEY,$m.EBANK_AI_TELEGRAM_KEY,$m.MCP_BOT_SECRET,$m.EBANK_MCP_KEY,$b.EBANK_BOT_KEY)
  if(@($keys | Where-Object {$_.Length -lt 32}).Count -or @($keys|Select-Object -Unique).Count -ne $keys.Count){throw 'Independent private machine keys required'}
  Write-Host 'PASS isolated QA project, fourteen steady services + one init, six named volumes, private ports, no external credentials.'
  if($Action -eq 'Validate'){return}
  if($Action -eq 'Build'){
    # Only changed modules; unchanged baseline image tags are reused. No build occurs on Start.
    docker compose @dc build ebank-service credit-service gateway mcp-server telegram-bot angular ai-agent-service
    if($LASTEXITCODE){throw 'Candidate builds failed'}
  } elseif($Action -eq 'Start'){
    docker compose @dc up -d --no-build --pull never --wait --wait-timeout 600 keycloak
    if($LASTEXITCODE){throw 'QA Keycloak start failed'}
    python "$root\keycloak\bootstrap_onboarding.py" --base-url http://localhost:28500 --credentials-file $envFile --apply
    if($LASTEXITCODE){throw 'QA onboarding bootstrap failed'}
    docker compose @dc up -d --no-build --pull never --wait --wait-timeout 600
    if($LASTEXITCODE){throw 'QA stack start failed'}
    docker compose @dc ps
  } else{
    docker compose @dc stop
    if($LASTEXITCODE -or (docker ps -q --filter "label=com.docker.compose.project=$qa")){throw 'QA scope stop failed'}
    Write-Host 'QA stopped; all QA and official persistent volumes retained.'
  }
} finally {foreach($n in $saved.Keys){[Environment]::SetEnvironmentVariable($n,$saved[$n],'Process')}}
