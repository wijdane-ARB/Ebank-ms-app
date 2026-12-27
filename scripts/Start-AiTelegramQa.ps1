param(
    [ValidateSet('Validate','Enable','Restore')][string]$Action = 'Validate',
    [string]$EnvFile = 'D:\E-Bank-Spring-AI-QA-20261227\.env.ai-qa',
    [string]$TokenFile = 'D:\E-Bank-Spring-AI-QA-20261227\telegram-qa-token.txt',
    [switch]$ConfirmLiveQa
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$VerbosePreference = 'SilentlyContinue'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$qa = 'ebank-spring-ai-qa'
$qaDir = 'D:\E-Bank-Spring-AI-QA-20261227'
$expectedBot = 'Wijdane_EBank_AI_QA_bot'
$token = $null
$tokenId = $null
$privatePrefix = 'EBANK_|MCP_|TELEGRAM_|COMPOSE_|AI_AGENT_'
$old = @{}
$environmentCaptured = $false
$changed = $false
$overlay = Join-Path $root 'compose.ai.telegram.qa.yml'

function Resolve-PrivateFile([string]$Path,[string]$ExpectedName) {
    $item = Get-Item -LiteralPath $Path -ErrorAction Stop
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Expected a regular private QA file; symbolic links are not allowed.'
    }
    if ($item.Name -ne $ExpectedName -or $item.Directory.FullName -ne $script:qaDir -or
            ($item.Directory.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Use only the dedicated QA private directory; official configuration is forbidden.'
    }
    return $item.FullName
}

function Read-ComposeConfig([string[]]$Arguments) {
    $output = docker compose @Arguments config --format json 2>$null | Out-String
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($output)) {
        throw 'QA compose validation failed; resolved configuration was not displayed.'
    }
    try { return ($output | ConvertFrom-Json) }
    catch { throw 'Invalid QA compose configuration; resolved configuration was not displayed.' }
}

function Assert-QaConfig($Config,[bool]$Live) {
    if ($Config.name -ne $script:qa -or @($Config.services.PSObject.Properties).Count -ne 15) {
        throw 'Unexpected QA project or service inventory.'
    }
    if (@($Config.volumes.PSObject.Properties).Count -ne 6) { throw 'Unexpected QA volume inventory.' }
    foreach ($v in $Config.volumes.PSObject.Properties) {
        if ($v.Value.name -ne ("$($script:qa)_" + $v.Name) -or $v.Value.external) {
            throw 'Non-QA volume mapping refused.'
        }
    }
    foreach ($svc in $Config.services.PSObject.Properties) {
        $ports = @($svc.Value.ports | Where-Object { $_ })
        if ($svc.Name -eq 'angular' -or $svc.Name -eq 'keycloak') {
            $published = if ($svc.Name -eq 'angular') {'14500'} else {'28500'}
            if ($ports.Count -ne 1 -or $ports[0].host_ip -ne '127.0.0.1' -or
                    [string]$ports[0].published -ne $published) {
                throw 'Unexpected QA public port mapping.'
            }
        } elseif ($ports.Count -ne 0) { throw 'Unexpected additional published service port.' }
    }
    $ai = $Config.services.'ai-agent-service'.environment
    $credit = $Config.services.'credit-service'.environment
    $bot = $Config.services.'telegram-bot'
    if ($ai.EBANK_ISSUER -ne 'http://localhost:28500/realms/ebank-realm' -or
        $ai.EBANK_AI_PROVIDER -ne 'ollama' -or $ai.EBANK_OPENAI_KEY -or
        $ai.EBANK_AI_EXTERNAL_AUTHORIZED -ne 'false' -or $ai.EBANK_AI_ENABLED -ne 'true') {
        throw 'Non-local model, wrong issuer or inactive QA agent refused.'
    }
    if ($Config.services.keycloak.environment.KC_HOSTNAME -ne 'http://localhost:28500' -or
        $credit.EBANK_FRONTEND_ORIGIN -ne 'http://localhost:14500' -or
        $Config.services.keycloak.environment.EBANK_FRONTEND_ORIGIN -ne 'http://localhost:14500') {
        throw 'Unexpected QA frontend or identity origin.'
    }
    $botNetworks = @($bot.networks.PSObject.Properties.Name | Sort-Object)
    if ($Live) {
        if (($botNetworks -join ',') -ne 'mcp-plane,telegram-egress' -or
            $bot.environment.TELEGRAM_BOT_TOKEN -cne $script:token -or
            $credit.EBANK_TELEGRAM_BOT_USERNAME -cne $script:expectedBot -or
            $bot.environment.EBANK_AI_TELEGRAM_ENABLED -ne 'true') {
            throw 'Live bot overlay is not the dedicated QA configuration.'
        }
        if (-not $Config.networks.'mcp-plane'.internal -or $Config.networks.'telegram-egress'.internal) {
            throw 'Unsafe or unavailable QA Telegram network.'
        }
    } else {
        if (($botNetworks -join ',') -ne 'mcp-plane' -or
            -not [string]::IsNullOrEmpty($bot.environment.TELEGRAM_BOT_TOKEN)) {
            throw 'Blank-token QA baseline must remain offline.'
        }
    }
}

function Get-QaServiceId([string]$Service,[bool]$RequireRunning) {
    $selector = @('ps','-aq','--filter',"label=com.docker.compose.project=$script:qa",
                  '--filter',"label=com.docker.compose.service=$Service")
    $ids = @(docker @selector 2>$null | Where-Object { $_ })
    if ($LASTEXITCODE -ne 0 -or $ids.Count -ne 1) {
        throw 'Expected exactly one existing scoped QA container.'
    }
    $id = $ids[0].Trim()
    if ($id -notmatch '^[a-f0-9]{12,64}$') { throw 'Unexpected container ID.' }
    $state = docker inspect --format '{{.State.Status}}' $id 2>$null
    if ($LASTEXITCODE -ne 0 -or ($RequireRunning -and $state -ne 'running')) {
        throw 'QA container not running.'
    }
    return $id
}

function Test-QAAppRunning {
    $angular = Get-QaServiceId 'angular' $true
    $keycloak = Get-QaServiceId 'keycloak' $true
    $web = @(docker port $angular 80/tcp 2>$null)
    if ($LASTEXITCODE -ne 0 -or $web.Count -ne 1 -or $web[0] -ne '127.0.0.1:14500') {
        throw 'Running QA Angular port mismatch.'
    }
    $kc = @(docker port $keycloak 8080/tcp 2>$null)
    if ($LASTEXITCODE -ne 0 -or $kc.Count -ne 1 -or $kc[0] -ne '127.0.0.1:28500') {
        throw 'Running QA Keycloak port mismatch.'
    }
    $credit = Get-QaServiceId 'credit-service' $true
    $bot = Get-QaServiceId 'telegram-bot' $false
    return @{Credit=$credit;Bot=$bot}
}

function Read-QaContainerEnv([string]$Id,[string]$Key) {
    # Only inspect already validated QA container IDs. Keep env in memory.
    $json = docker inspect --format '{{json .Config.Env}}' $Id 2>$null | Out-String
    if ($LASTEXITCODE -ne 0) { throw 'Unable to inspect scoped QA container environment.' }
    try {
        $entries = @((ConvertFrom-Json -InputObject $json) | Where-Object {
            $_.StartsWith($Key+'=',[StringComparison]::Ordinal)
        })
        if ($entries.Count -ne 1) { throw 'Missing or ambiguous QA environment key.' }
        return $entries[0].Substring($Key.Length+1)
    } catch { throw 'Unable to verify scoped QA container environment.' }
}

function Read-QaContainerNetworks([string]$Id) {
    $json = docker inspect --format '{{json .NetworkSettings.Networks}}' $Id 2>$null | Out-String
    if ($LASTEXITCODE -ne 0) { throw 'Unable to inspect scoped QA container networks.' }
    return (((ConvertFrom-Json -InputObject $json).PSObject.Properties.Name | Sort-Object) -join ',')
}

function Assert-NoDuplicatePoller([string]$AllowedQaId,[bool]$ExpectLiveQa) {
    # Docker renders only the non-secret numeric ID prefix, never any full
    # credential from an existing container. No token IDs are printed.
    $ids = @(docker ps -q 2>$null | Where-Object { $_ })
    if ($LASTEXITCODE -ne 0) { throw 'Unable to enumerate running containers safely.' }
    $pollerCount = 0
    $template = '{{range .Config.Env}}{{if eq (index (split . "=") 0) "TELEGRAM_BOT_TOKEN"}}{{index (split (index (split . "=") 1) ":") 0}}{{end}}{{end}}'
    foreach ($id in $ids) {
        if ($id -notmatch '^[a-f0-9]{12,64}$') { throw 'Unexpected running container ID.' }
        $prefix = docker inspect --format $template $id 2>$null
        if ($LASTEXITCODE -ne 0) { throw 'Unable to verify running poller identity safely.' }
        if ($prefix -ceq $script:tokenId) {
            $pollerCount++
            # IDs from docker ps and docker ps -aq both use the short ID form.
            if (-not $ExpectLiveQa -or $id -cne $AllowedQaId) {
                throw 'Dedicated token already assigned to another running container; activation refused.'
            }
        }
    }
    if ($ExpectLiveQa -and $pollerCount -ne 1) { throw 'Expected exactly one dedicated QA token holder.' }
}

function Assert-TelegramIdentity {
    # Invoked only by explicitly approved Enable, never by Validate or Restore.
    # The token remains an in-process variable and is never passed to a CLI.
    try {
        $api = 'https://api.telegram.org/bot'+$script:token+'/'
        $me = Invoke-RestMethod -Method Post -Uri ($api+'getMe') -TimeoutSec 12 -MaximumRedirection 0 -ErrorAction Stop
        if (-not $me.ok -or -not $me.result.is_bot -or
            [string]$me.result.id -cne $script:tokenId -or $me.result.username -cne $script:expectedBot) {
            throw 'Identity mismatch.'
        }
        $info = Invoke-RestMethod -Method Post -Uri ($api+'getWebhookInfo') -TimeoutSec 12 -MaximumRedirection 0 -ErrorAction Stop
        if (-not $info.ok -or $info.result.url -or $null -eq $info.result.pending_update_count) {
            throw 'Webhook or malformed response.'
        }
        if ([int]$info.result.pending_update_count -ne 0) {
            throw 'Unreviewed updates pending.'
        }
    } catch {
        throw 'Dedicated Telegram identity/webhook check failed or pending messages exist; no polling enabled.'
    }
    Write-Host 'PASS dedicated QA Telegram identity (prefix + exact username), no webhook, no unreviewed queued updates.'
}

function Stop-QaBot {
    $id = Get-QaServiceId 'telegram-bot' $false
    docker stop $id *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Unable to stop the scoped QA bot.' }
}

function Recreate-QaService([string[]]$Arguments,[string]$Service) {
    # Exactly one scoped service; never up/down a whole stack, never rebuild.
    docker compose @Arguments up -d --no-deps --force-recreate --no-build --pull never --wait --wait-timeout 180 $Service *> $null
    if ($LASTEXITCODE -ne 0) { Write-Host ('QA service recreate failed: '+$Service+'; exit='+$LASTEXITCODE); throw 'Scoped QA restart failed; diagnostics intentionally not printed.' }
}

function Restore-Baseline([string[]]$Base,$Baseline) {
    Stop-QaBot
    [Environment]::SetEnvironmentVariable('EBANK_QA_TELEGRAM_BOT_TOKEN',$null,'Process')
    [Environment]::SetEnvironmentVariable('EBANK_QA_TELEGRAM_BOT_USERNAME',$null,'Process')
    Recreate-QaService $Base 'credit-service'
    Recreate-QaService $Base 'telegram-bot'
    $live = Test-QAAppRunning
    if ((Read-QaContainerEnv $live.Bot 'TELEGRAM_BOT_TOKEN') -ne '' -or
        (Read-QaContainerNetworks $live.Bot) -ne ($script:qa+'_mcp-plane') -or
        (Read-QaContainerEnv $live.Credit 'EBANK_TELEGRAM_BOT_USERNAME') -cne
            $Baseline.services.'credit-service'.environment.EBANK_TELEGRAM_BOT_USERNAME) {
        throw 'Unable to verify the restored blank-token QA baseline.'
    }
    Write-Host 'PASS QA credit and bot restored (blank token, private mcp-plane only); volumes retained.'
}

try {
    if ($Action -eq 'Enable' -and -not $ConfirmLiveQa) {
        throw 'Explicit -ConfirmLiveQa required after the browser regression is complete.'
    }
    $EnvFile = Resolve-PrivateFile $EnvFile '.env.ai-qa'
    if ($EnvFile.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)) {
        throw 'Private environment must stay outside Git.'
    }
    $qaTokenEntries = @(Select-String -LiteralPath $EnvFile -Pattern '^\s*TELEGRAM_BOT_TOKEN\s*=' | ForEach-Object Line)
    if ($qaTokenEntries.Count -ne 1 -or (($qaTokenEntries[0] -split '=',2)[1]).Trim().Trim('"').Trim("'") -ne '') {
        throw 'Keep TELEGRAM_BOT_TOKEN blank in the baseline QA environment file.'
    }
    # Remove inherited E-Bank and Compose values. Restore exactly what was
    # present in the caller process in the finally block.
    foreach ($entry in @(Get-ChildItem Env: | Where-Object { $_.Name -match "^($privatePrefix)" })) {
        $old[$entry.Name] = $entry.Value
    }
    $environmentCaptured = $true
    foreach ($name in $old.Keys) {
        [Environment]::SetEnvironmentVariable($name,$null,'Process')
    }
    $base = @('-p',$qa,'--env-file',$EnvFile,'-f',"$root\docker-compose.yml",
        '-f',"$root\compose.hardening.yml",'-f',"$root\compose.qa.yml",
        '-f',"$root\compose.ai.yml",'-f',"$root\compose.ai.qa.yml")
    $baseline = Read-ComposeConfig $base
    Assert-QaConfig $baseline $false
    if ($Action -eq 'Restore') {
        $null = Test-QAAppRunning
        Restore-Baseline $base $baseline
        return
    }

    $TokenFile = Resolve-PrivateFile $TokenFile 'telegram-qa-token.txt'
    try { $token = (Get-Content -LiteralPath $TokenFile -Raw -ErrorAction Stop).Trim() }
    catch { throw 'Unable to read the private QA Telegram token file.' }
    if ($token -cnotmatch '^([0-9]{5,15}):[A-Za-z0-9_-]{20,100}$') {
        throw 'Malformed dedicated QA token.'
    }
    $tokenId = ($token -split ':',2)[0]
    [Environment]::SetEnvironmentVariable('EBANK_QA_TELEGRAM_BOT_TOKEN',$token,'Process')
    [Environment]::SetEnvironmentVariable('EBANK_QA_TELEGRAM_BOT_USERNAME',$expectedBot,'Process')
    $liveArgs = $base + @('-f',$overlay)
    $liveConfig = Read-ComposeConfig $liveArgs
    Assert-QaConfig $liveConfig $true
    Write-Host 'PASS QA compose chain: exact ports, dedicated volumes, Ollama only, correct live-only bot network; baseline token blank.'
    if ($Action -eq 'Validate') {
        Write-Host 'No Telegram API call or container change during Validate.'
        return
    }

    $running = Test-QAAppRunning
    $agentId = Get-QaServiceId 'ai-agent-service' $true
    $agentHealth = docker inspect --format '{{.State.Health.Status}}' $agentId 2>$null
    if ($LASTEXITCODE -ne 0 -or $agentHealth -ne 'healthy') { throw 'QA AI agent must be healthy before live bot enablement.' }
    if ((Read-QaContainerEnv $running.Bot 'TELEGRAM_BOT_TOKEN') -ne '' -or
        (Read-QaContainerNetworks $running.Bot) -ne ($qa+'_mcp-plane')) {
        throw 'QA bot is not in its blank-token baseline; restore before enabling.'
    }
    Assert-NoDuplicatePoller '' $false
    Assert-TelegramIdentity

    # Recreate only the QA credit and bot services so linking points to the
    # dedicated bot, never to the official Telegram bot.
    $changed = $true
    Write-Host 'QA activation stage: stop existing blank-token bot'
    Stop-QaBot
    Write-Host 'QA activation stage: recreate scoped credit service'
    Recreate-QaService $liveArgs 'credit-service'
    Write-Host 'QA activation stage: recreate scoped Telegram bot'
    Recreate-QaService $liveArgs 'telegram-bot'
    Write-Host 'QA activation stage: verify running scoped services'
    $running = Test-QAAppRunning
    Write-Host 'QA activation stage: verify token, network, username and origin (values never printed)'
    $checks = [ordered]@{
        tokenMatches = ((Read-QaContainerEnv $running.Bot 'TELEGRAM_BOT_TOKEN') -ceq $token)
        networksMatch = ((Read-QaContainerNetworks $running.Bot) -eq (($qa+'_mcp-plane')+','+($qa+'_telegram-egress')))
        usernameMatches = ((Read-QaContainerEnv $running.Credit 'EBANK_TELEGRAM_BOT_USERNAME') -ceq $expectedBot)
        originMatches = ((Read-QaContainerEnv $running.Credit 'EBANK_FRONTEND_ORIGIN') -eq 'http://localhost:14500')
    }
    foreach($key in $checks.Keys){Write-Host ('QA activation check: '+$key+'='+$checks[$key])}

    if ((Read-QaContainerEnv $running.Bot 'TELEGRAM_BOT_TOKEN') -cne $token -or
        (Read-QaContainerNetworks $running.Bot) -ne (($qa+'_mcp-plane')+','+($qa+'_telegram-egress')) -or
        (Read-QaContainerEnv $running.Credit 'EBANK_TELEGRAM_BOT_USERNAME') -cne $expectedBot -or
        (Read-QaContainerEnv $running.Credit 'EBANK_FRONTEND_ORIGIN') -ne 'http://localhost:14500') {
        throw 'Live dedicated QA bot container verification failed.'
    }
    Write-Host 'QA activation stage: verify unique polling container'
    Assert-NoDuplicatePoller $running.Bot $true
    # No extra getUpdates here. Only the one verified QA bot polls.
    $changed = $false
    Write-Host 'PASS exactly one scoped QA bot with dedicated identity and correct link configuration. Live user-flow test still required.'
} catch {
    # Do not rethrow raw PowerShell/native errors containing private values or URLs.
    if ($changed) {
        try { Restore-Baseline $base $baseline }
        catch {
            try { Stop-QaBot } catch {}
            throw 'Live QA enablement failed; baseline restoration failed. Scoped QA bot stop attempted; review QA state.'
        }
        throw 'Live QA enablement failed; blank-token QA baseline restored.'
    }
    # Preserve deliberately sanitized validation messages only.
    $message = $_.Exception.Message
    if ($message -match '^(Expected |Unexpected |Dedicated |Blank-token |Keep |Use only |Non-QA |Non-local |Unsafe |Private |Explicit |Malformed |Unable to |QA |Live |Scoped )' -and
        $message -notmatch 'https?://|[0-9]{5,15}:[A-Za-z0-9_-]{20,100}') {
        throw $message
    }
    throw 'Telegram QA launcher failed safely; no credential details disclosed.'
} finally {
    if ($environmentCaptured) {
        foreach ($entry in @(Get-ChildItem Env: | Where-Object { $_.Name -match "^($privatePrefix)" })) {
            [Environment]::SetEnvironmentVariable($entry.Name,$null,'Process')
        }
        foreach ($name in $old.Keys) { [Environment]::SetEnvironmentVariable($name,$old[$name],'Process') }
    }
    $token = $null
    $tokenId = $null
}
