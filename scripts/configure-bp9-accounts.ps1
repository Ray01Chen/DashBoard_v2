param(
    [ValidateRange(1, 65535)][int] $Port = 43871,
    [ValidateSet('manager', 'admin')][string] $Operator = 'manager'
)

$ErrorActionPreference = 'Stop'
$base = "http://127.0.0.1:$Port"
$standard = @('production.read', 'issues.write', 'data.export', 'settings.manage', 'users.manage')
$passwords = @{}

function Invoke-Bp9($Session, $Method, $Path, $Data, [string] $PasswordFor) {
    $request = @{ Uri = "$base$Path"; Method = $Method; WebSession = $Session
        ContentType = 'application/json; charset=utf-8'; MaximumRedirection = 0; TimeoutSec = 15 }
    $pointer = [IntPtr]::Zero
    try {
        if ($PasswordFor) {
            $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($passwords[$PasswordFor])
            $Data.password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
        }
        if ($null -ne $Data) { $request.Body = ConvertTo-Json -InputObject $Data -Compress }
        Invoke-RestMethod @request
    } catch {
        $status = if ($_.Exception.Response) { [int] $_.Exception.Response.StatusCode } else { 'unreachable' }
        throw "$Method $Path failed ($status). No password was printed. Verify the updated BP9 app is running and the credentials are correct."
    } finally {
        if ($PasswordFor) { $Data.Remove('password') }
        if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
    }
}

function Connect-Bp9([string] $Name, $SiteId) {
    $session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
    $login = @{ username = $Name }
    if ($SiteId) { $login.siteId = $SiteId }
    $result = Invoke-Bp9 $session POST '/api/auth/login' $login $Name
    @{ Session = $session; User = $result.user }
}

try {
    $passwords[$Operator] = Read-Host "Current password for $Operator" -AsSecureString
    if (!$passwords[$Operator].Length) { throw 'A password is required.' }
    $operatorLogin = Connect-Bp9 $Operator
    if ($operatorLogin.User.systemRole -ne 'system_admin') { throw 'The operator must be a System Admin.' }
    $operatorSession = $operatorLogin.Session
    $sites = (Invoke-Bp9 $operatorSession GET '/api/admin/sites').sites
    $site = $sites | Where-Object { $_.site_code -eq 'BP9' -and $_.is_active }
    if (!$site) { throw 'Active BP9 site not found.' }
    $accounts = @{}
    foreach ($account in (Invoke-Bp9 $operatorSession GET '/api/admin/users').users) {
        $accounts[$account.username] = $account
    }
    foreach ($name in @('member', 'manager', 'system', 'admin')) {
        if (!$accounts[$name] -and $name -in @('member', 'manager')) { throw "$name is missing." }
        if ($accounts[$name] -and (!$accounts[$name].is_active -or $accounts[$name].finance_access)) {
            throw "$name is inactive or protected; no accounts have been changed."
        }
        if ($name -ne 'admin' -and $accounts[$name].system_role -eq 'system_admin' -and
            ($accounts[$name].memberships | Where-Object { $_.site_id -ne $site.id })) {
            throw "$name has access outside BP9 that would be changed by demotion. No accounts have been changed."
        }
        if (!$passwords.ContainsKey($name)) {
            $prompt = if ($accounts[$name]) { 'Current' } else { 'New' }
            $passwords[$name] = Read-Host "$prompt password for $name" -AsSecureString
        }
        if (!$passwords[$name].Length -or $passwords[$name].Length -gt 200) {
            throw "Enter a nonempty password of at most 200 characters for $name."
        }
        if ($accounts[$name] -and $name -ne $Operator) { [void](Connect-Bp9 $name) }
    }

    # Establish and verify the replacement administrator before any demotion.
    if (!$accounts['admin']) {
        $accounts['admin'] = (Invoke-Bp9 $operatorSession POST '/api/admin/users' @{
            username = 'admin'; display_name = 'admin'; system_role = 'system_admin'
            site_id = $site.id; site_role = 'site_admin'; permissions = $standard
        } 'admin').user
    } elseif ($accounts['admin'].system_role -ne 'system_admin' -or $accounts['admin'].display_name -cne 'admin') {
        [void](Invoke-Bp9 $operatorSession PATCH "/api/admin/users/$($accounts['admin'].id)" @{
            system_role = 'system_admin'; display_name = 'admin'
        })
    }
    $adminLogin = Connect-Bp9 'admin' $site.id
    if ($adminLogin.User.systemRole -ne 'system_admin') { throw 'Admin login verification failed.' }
    $adminSession = $adminLogin.Session
    [void](Invoke-Bp9 $adminSession GET '/api/admin/users')
    if (!$adminLogin.User.permissions.Contains('users.manage')) {
        $adminGrants = @($adminLogin.User.permissions) + 'users.manage'
        [void](Invoke-Bp9 $adminSession PUT "/api/admin/users/$($accounts['admin'].id)/sites/$($site.id)" @{
            role = 'site_admin'; permissions = $adminGrants
        })
    }

    $roles = [ordered]@{ member = 'user'; system = 'site_admin'; manager = 'site_user' }
    foreach ($name in $roles.Keys) {
        $account = $accounts[$name]
        $siteRole = $roles[$name]
        if (!$account) {
            [void](Invoke-Bp9 $adminSession POST '/api/admin/users' @{
                username = $name; display_name = $name; system_role = 'user'
                site_id = $site.id; site_role = $siteRole; permissions = $standard
            } $name)
            continue
        }
        if ($account.system_role -ne 'user' -or $account.display_name -cne $name) {
            [void](Invoke-Bp9 $adminSession PATCH "/api/admin/users/$($account.id)" @{
                system_role = 'user'; display_name = $name
            })
        }
        $membership = $account.memberships | Where-Object { $_.site_id -eq $site.id }
        if ($account.system_role -eq 'user' -and $membership.role -eq $siteRole) { continue }
        $grants = if ($membership) { @($membership.permissions) } else { $standard }
        if ($siteRole -eq 'user') { $grants = @($grants | Where-Object { $_ -notin @('users.manage', 'settings.manage') }) }
        # Global admins cannot actively grant pricing. The API keeps grants already stored on local memberships.
        $grants = @($grants | Where-Object { $_ -notlike 'pricing.*' })
        if ($grants -notcontains 'production.read') { $grants += 'production.read' }
        [void](Invoke-Bp9 $adminSession PUT "/api/admin/users/$($account.id)/sites/$($site.id)" @{
            role = $siteRole; permissions = $grants
        })
    }

    foreach ($name in @('member', 'manager', 'system', 'admin')) {
        $expectedGlobal = if ($name -eq 'admin') { 'system_admin' } else { 'user' }
        $expectedSite = if ($name -eq 'admin') { 'site_admin' } else { $roles[$name] }
        $verified = (Connect-Bp9 $name $site.id).User
        if ($verified.displayName -cne $name -or $verified.systemRole -ne $expectedGlobal -or $verified.siteRole -ne $expectedSite) {
            throw "BP9 verification failed for $name."
        }
        Write-Host "$name : $expectedGlobal / $expectedSite (login verified)"
    }
} finally {
    foreach ($secret in $passwords.Values) { $secret.Dispose() }
}
