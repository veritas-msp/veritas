/**
 * PowerShell run by the Veritas RMM agent on a Hyper-V host (as SYSTEM). Read only: it
 * lists the host, its fixed volumes and its VMs, and prints one JSON document between
 * markers. Written for Windows PowerShell 5.1; enum values are read with ToString() and
 * integration services by id, so a French or German Windows gives the same output.
 */
export const HYPERV_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
function Iso($d) {
  if ($d -is [datetime] -and $d.Year -gt 1700) { return $d.ToUniversalTime().ToString('o') }
  return $null
}
try { Import-Module Hyper-V -ErrorAction Stop } catch {
  Write-Output 'VERITAS_HYPERV_ERROR The Hyper-V PowerShell module is not installed on this machine.'
  exit 2
}
$os = Get-CimInstance Win32_OperatingSystem
$cs = Get-CimInstance Win32_ComputerSystem
$cpuLoad = $null
try { $cpuLoad = [math]::Round((Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average, 1) } catch {}
$ip = $null
try {
  $ip = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
    Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
    Sort-Object InterfaceMetric | Select-Object -First 1).IPAddress
} catch {}
$cluster = $null
try { if (Get-Command Get-Cluster -ErrorAction SilentlyContinue) { $cluster = (Get-Cluster -ErrorAction Stop).Name } } catch {}

$kvpOs = @{}
try {
  foreach ($k in Get-CimInstance -Namespace root\virtualization\v2 -ClassName Msvm_KvpExchangeComponent -ErrorAction Stop) {
    foreach ($item in $k.GuestIntrinsicExchangeItems) {
      $x = [xml]$item
      $props = $x.INSTANCE.PROPERTY
      $n = ($props | Where-Object { $_.NAME -eq 'Name' }).VALUE
      if ($n -eq 'OSName') { $kvpOs[[string]$k.SystemName] = ($props | Where-Object { $_.NAME -eq 'Data' }).VALUE }
    }
  }
} catch {}
$lastBackup = @{}
try {
  foreach ($c in Get-CimInstance -Namespace root\virtualization\v2 -ClassName Msvm_ComputerSystem -ErrorAction Stop) {
    if ([string]$c.Name -match '^[0-9A-Fa-f]{8}-') { $lastBackup[[string]$c.Name] = Iso $c.LastSuccessfulBackupTime }
  }
} catch {}

$vms = @()
foreach ($vm in Get-VM) {
  $id = [string]$vm.VMId
  $disk = [int64]0
  try {
    foreach ($d in Get-VMHardDiskDrive -VM $vm) {
      if ($d.Path) { try { $disk += [int64](Get-VHD -Path $d.Path -ErrorAction Stop).Size } catch {} }
    }
  } catch {}
  $snaps = @()
  try { $snaps = @(Get-VMSnapshot -VM $vm -ErrorAction Stop) } catch {}
  $oldest = $null
  if ($snaps.Count -gt 0) { $oldest = Iso (($snaps | Sort-Object CreationTime | Select-Object -First 1).CreationTime) }
  $ips = @()
  try {
    $ips = @((Get-VMNetworkAdapter -VM $vm).IPAddresses |
      Where-Object { $_ -match '^\d+\.\d+\.\d+\.\d+$' -and $_ -notlike '169.254.*' })
  } catch {}
  $hb = $null
  try {
    $svc = Get-VMIntegrationService -VM $vm | Where-Object { [string]$_.Id -like '*84EAAE65-2F2E-45F5-9BB5-0E857DC8EB47' }
    if ($svc -and $svc.Enabled) { $hb = [string]$svc.PrimaryOperationalStatus }
  } catch {}
  $vms += @{
    id = $id
    name = $vm.Name
    state = [string]$vm.State
    cpuUsage = $vm.CPUUsage
    vcpu = $vm.ProcessorCount
    memStartup = [int64]$vm.MemoryStartup
    memAssigned = [int64]$vm.MemoryAssigned
    dynamicMemory = [bool]$vm.DynamicMemoryEnabled
    uptime = [int64]$vm.Uptime.TotalSeconds
    generation = $vm.Generation
    version = [string]$vm.Version
    replicationState = [string]$vm.ReplicationState
    replicationHealth = [string]$vm.ReplicationHealth
    heartbeat = $hb
    ips = @($ips)
    diskBytes = $disk
    checkpoints = $snaps.Count
    oldestCheckpoint = $oldest
    guestOs = $kvpOs[$id]
    lastBackup = $lastBackup[$id]
  }
}

$vols = @()
try {
  foreach ($v in Get-Volume | Where-Object { $_.DriveLetter -and [string]$_.DriveType -eq 'Fixed' -and $_.Size -gt 0 }) {
    $vols += @{ name = "$($v.DriveLetter):"; label = $v.FileSystemLabel; size = [int64]$v.Size; free = [int64]$v.SizeRemaining }
  }
} catch {}

$out = @{
  host = @{
    name = $env:COMPUTERNAME
    os = $os.Caption
    osVersion = $os.Version
    ip = $ip
    cluster = $cluster
    logicalProcessors = $cs.NumberOfLogicalProcessors
    memBytes = [int64]$cs.TotalPhysicalMemory
    memFreeBytes = [int64]$os.FreePhysicalMemory * 1024
    cpuLoad = $cpuLoad
  }
  vms = @($vms)
  volumes = @($vols)
  readAt = (Get-Date).ToUniversalTime().ToString('o')
}
Write-Output 'VERITAS_HYPERV_BEGIN'
Write-Output ($out | ConvertTo-Json -Depth 6 -Compress)
Write-Output 'VERITAS_HYPERV_END'
`;
