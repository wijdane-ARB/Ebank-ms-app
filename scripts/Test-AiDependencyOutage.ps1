param([Parameter(Mandatory=$true)][string]$EnvFile,[ValidateSet("All","Mcp","Ollama")][string]$Phase="All",[ValidatePattern("^[A-Za-z0-9_-]{1,50}$")][string]$EvidencePrefix="browser-evidence-outage",[switch]$VerifyUnifiedBot)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$qaRoot='D:\E-Bank-Spring-AI-QA-20261227'
$envPath=(Resolve-Path -LiteralPath $EnvFile).Path
if($envPath -ne "$qaRoot\.env.ai-qa"){throw 'Only the dedicated private QA configuration is permitted'}
& "$root\scripts\Start-AiQa.ps1" -Action Validate -EnvFile $envPath
if(!$?){throw 'QA validation failed'}
$dc=@('-p','ebank-spring-ai-qa','--env-file',$envPath,'-f',"$root\docker-compose.yml",'-f',"$root\compose.hardening.yml",'-f',"$root\compose.qa.yml",'-f',"$root\compose.ai.yml",'-f',"$root\compose.ai.qa.yml")
function Scoped([string]$service){
    $ids=@(docker ps -q --filter 'label=com.docker.compose.project=ebank-spring-ai-qa' --filter "label=com.docker.compose.service=$service")
    if($LASTEXITCODE -or $ids.Count -ne 1){throw "Expected one running QA $service"}
    return $ids[0]
}
function Health([string]$id){
    $until=[DateTime]::UtcNow.AddSeconds(240)
    do {
       if((docker inspect --format '{{.State.Health.Status}}' $id) -eq 'healthy'){return}
       Start-Sleep -Seconds 3
    }while([DateTime]::UtcNow -lt $until)
    throw 'QA service did not return healthy'
}
function Browser([string]$name,[string]$expected){
    $env:EBANK_QA_AI_CASE='outage';$env:EBANK_QA_AI_OUTAGE_EXPECT=$expected
    $env:EBANK_SCREENSHOTS="$qaRoot\$EvidencePrefix-$name"
    & node "$root\ebank-angular\qa\assistant-browser.cjs" 2>&1 | Tee-Object "$qaRoot\$EvidencePrefix-$name.log"
    if($LASTEXITCODE){throw "Actual browser $name outage failed"}
}
# All environment settings are process-local; nothing in the private env file is modified.
Get-Content -LiteralPath $envPath | ForEach-Object {if($_ -match '^([A-Z][A-Z0-9_]*)=(.*)$'){[Environment]::SetEnvironmentVariable($Matches[1],$Matches[2],'Process')}}
$env:EBANK_QA_DEMO='true';$env:EBANK_QA_PROJECT='ebank-spring-ai-qa'
$env:EBANK_QA_BASE='http://localhost:14500';$env:EBANK_QA_KEYCLOAK='http://localhost:28500'
$env:EBANK_QA_RECORD='true';$env:EBANK_QA_AI_WRITE='false'
$env:EBANK_CHROMIUM='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$original=$env:EBANK_OLLAMA_URL
if($original -ne 'http://host.docker.internal:11434'){throw 'Unexpected baseline Ollama endpoint'}
$mcp=Scoped 'mcp-server';$agent=Scoped 'ai-agent-service'
# Real dependency is stopped; restore in finally even if browser assertion fails.
if($Phase -in @("All","Mcp")){
try {
    docker stop --timeout 15 $mcp | Out-Null
    if($LASTEXITCODE){throw 'Scoped MCP stop failed'}
    Browser 'mcp' 'UNAVAILABLE'
} finally {
    docker start $mcp | Out-Null
    if($LASTEXITCODE){throw 'Scoped MCP restore failed'}
    Health $mcp
}
}
# Real connection failure for this agent only: use an unserved local host port, never stop global Ollama.
if($Phase -in @("All","Ollama")){
$probe=Test-NetConnection -ComputerName '127.0.0.1' -Port 11999 -InformationLevel Quiet -WarningAction SilentlyContinue
if($probe){throw 'Refuse outage test: local test port already serves traffic'}
try {
    $env:EBANK_OLLAMA_URL='http://host.docker.internal:11999'
    $cfg=(docker compose @dc config --format json 2>$null|Out-String|ConvertFrom-Json)
    if($cfg.name -ne 'ebank-spring-ai-qa' -or $cfg.services.'ai-agent-service'.environment.EBANK_OLLAMA_URL -ne $env:EBANK_OLLAMA_URL){throw 'Wrong scoped unavailable-provider configuration'}
    docker compose @dc up -d --no-deps --no-build --pull never --wait --wait-timeout 300 ai-agent-service
    if($LASTEXITCODE){throw 'Scoped provider outage start failed'}
    Browser 'ollama' 'OFFLINE'
    if($VerifyUnifiedBot){
      & python "$root\tests\unified_bot_outage_qa.py" --confirm-fictional-qa-write 2>&1 | Tee-Object "$qaRoot\$EvidencePrefix-unified-bot.log"
      if($LASTEXITCODE){throw 'Actual internal unified bot outage verification failed'}
    }
} finally {
    $env:EBANK_OLLAMA_URL=$original
    docker compose @dc up -d --no-deps --no-build --pull never --wait --wait-timeout 300 ai-agent-service
    if($LASTEXITCODE){throw 'Scoped local provider restore failed'}
    Health (Scoped 'ai-agent-service')
}
}
Write-Host ('PASS selected actual outage(s) restored; only candidate services affected: '+$Phase)
