import { pool } from "../../database/db.js";

/**
 * Ready-made scripts an IT team uses every week. Loaded into an empty library the first time
 * the RMM schema is ready, and on demand from Administration → RMM → Scripts
 * (« Scripts prêts à l'emploi »). A name already present is skipped, so local edits are never
 * overwritten.
 *
 * Bodies stay plain ASCII: Windows PowerShell 5.1 reads a .ps1 without BOM in the ANSI code
 * page, so accents in the script itself would come out garbled. They run as SYSTEM / root.
 */
export const RMM_SCRIPT_PRESETS = [
  {
    name: "Nettoyage disque (temp, cache Windows Update, corbeille)",
    description:
      "Vide les dossiers temporaires, le cache Windows Update et la corbeille, puis affiche l'espace libéré.",
    platform: "windows",
    shell: "powershell",
    timeoutSeconds: 900,
    body: `$ErrorActionPreference = 'SilentlyContinue'
$drive = $env:SystemDrive.TrimEnd(':')
$before = (Get-PSDrive $drive).Free

$paths = @("$env:windir\\Temp\\*", "$env:SystemDrive\\Users\\*\\AppData\\Local\\Temp\\*")
foreach ($p in $paths) { Remove-Item -Path $p -Recurse -Force }

Stop-Service wuauserv, bits -Force
Remove-Item "$env:windir\\SoftwareDistribution\\Download\\*" -Recurse -Force
Start-Service bits, wuauserv

Clear-RecycleBin -Force

$after = (Get-PSDrive $drive).Free
"Espace libre avant : {0:N1} Go" -f ($before / 1GB)
"Espace libre apres : {0:N1} Go" -f ($after / 1GB)
"Libere : {0:N1} Go" -f (($after - $before) / 1GB)`,
  },
  {
    name: "Espace disque et santé des disques",
    description:
      "Liste les volumes (alerte sous 15 % libres) et l'état SMART des disques physiques.",
    platform: "windows",
    shell: "powershell",
    timeoutSeconds: 120,
    body: `"== Volumes =="
Get-Volume | Where-Object { $_.DriveLetter -and $_.Size -gt 0 } | ForEach-Object {
  $pct = [math]::Round($_.SizeRemaining / $_.Size * 100, 1)
  $flag = if ($pct -lt 15) { '  <-- ESPACE FAIBLE' } else { '' }
  "{0}:  {1,8:N1} Go libres / {2,8:N1} Go  ({3} %){4}" -f $_.DriveLetter, ($_.SizeRemaining / 1GB), ($_.Size / 1GB), $pct, $flag
}
""
"== Disques physiques =="
Get-PhysicalDisk | Format-Table FriendlyName, MediaType, HealthStatus, OperationalStatus, @{n='Taille (Go)';e={[math]::Round($_.Size / 1GB)}} -AutoSize | Out-String -Width 200`,
  },
  {
    name: "Réparer l'image Windows (DISM + SFC)",
    description:
      "DISM /RestoreHealth puis sfc /scannow. Long (jusqu'à 1 h) : à lancer hors heures de production.",
    platform: "windows",
    shell: "powershell",
    timeoutSeconds: 3600,
    body: `"== DISM /RestoreHealth =="
DISM.exe /Online /Cleanup-Image /RestoreHealth /NoRestart
"DISM code retour : $LASTEXITCODE"
""
"== SFC /scannow =="
sfc.exe /scannow | Out-String | ForEach-Object { $_ -replace [char]0, '' }
"SFC code retour : $LASTEXITCODE"`,
  },
  {
    name: "Réinitialiser Windows Update",
    description:
      "Arrête les services, renomme SoftwareDistribution et catroot2, puis relance la détection. Pour les mises à jour bloquées.",
    platform: "windows",
    shell: "powershell",
    timeoutSeconds: 600,
    body: `$ErrorActionPreference = 'Continue'
$services = 'wuauserv', 'bits', 'cryptsvc', 'msiserver'
Stop-Service $services -Force
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
Rename-Item "$env:windir\\SoftwareDistribution" "SoftwareDistribution.old-$stamp" -ErrorAction SilentlyContinue
Rename-Item "$env:windir\\System32\\catroot2" "catroot2.old-$stamp" -ErrorAction SilentlyContinue
Start-Service $services
UsoClient.exe StartScan
"Windows Update reinitialise. Une nouvelle detection est lancee."
Get-Service $services | Format-Table Name, Status -AutoSize | Out-String`,
  },
  {
    name: "Diagnostic réseau",
    description:
      "Configuration IP, passerelle, DNS, et tests vers la passerelle, Internet (ping et HTTPS) et la résolution de noms.",
    platform: "windows",
    shell: "powershell",
    timeoutSeconds: 180,
    body: `"== Cartes actives =="
Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway } | ForEach-Object {
  "{0} : {1}  passerelle {2}  DNS {3}" -f $_.InterfaceAlias, ($_.IPv4Address.IPAddress -join ', '), $_.IPv4DefaultGateway.NextHop, ($_.DNSServer.ServerAddresses -join ', ')
}
""
$gw = (Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway } | Select-Object -First 1).IPv4DefaultGateway.NextHop
if ($gw) { "Ping passerelle $gw : " + (Test-Connection $gw -Count 2 -Quiet) }
"Ping 1.1.1.1 : " + (Test-Connection 1.1.1.1 -Count 2 -Quiet)
try { $ip = (Resolve-DnsName www.microsoft.com -ErrorAction Stop | Where-Object IPAddress | Select-Object -First 1).IPAddress; "Resolution DNS : OK ($ip)" } catch { "Resolution DNS : ECHEC" }
"HTTPS vers www.microsoft.com:443 : " + (Test-NetConnection www.microsoft.com -Port 443 -WarningAction SilentlyContinue).TcpTestSucceeded`,
  },
  {
    name: "Vider le cache DNS",
    description: "ipconfig /flushdns et réenregistrement DNS de la machine.",
    platform: "windows",
    shell: "cmd",
    timeoutSeconds: 60,
    body: `ipconfig /flushdns
ipconfig /registerdns`,
  },
  {
    name: "Uptime et redémarrage en attente",
    description:
      "Dernier démarrage, durée de fonctionnement et redémarrage en attente (mises à jour, renommage, installation).",
    platform: "windows",
    shell: "powershell",
    timeoutSeconds: 60,
    body: `$os = Get-CimInstance Win32_OperatingSystem
$up = (Get-Date) - $os.LastBootUpTime
"Dernier demarrage : $($os.LastBootUpTime)"
"En marche depuis : {0} j {1} h {2} min" -f $up.Days, $up.Hours, $up.Minutes
""
$reasons = @()
if (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending') { $reasons += 'Composants Windows (CBS)' }
if (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired') { $reasons += 'Windows Update' }
if ((Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager' -Name PendingFileRenameOperations -ErrorAction SilentlyContinue).PendingFileRenameOperations) { $reasons += 'Fichiers a remplacer' }
$active = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\ComputerName\\ActiveComputerName').ComputerName
$pending = (Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\ComputerName\\ComputerName').ComputerName
if ($active -ne $pending) { $reasons += "Renommage ($active -> $pending)" }
if ($reasons) { "Redemarrage en attente : OUI (" + ($reasons -join ', ') + ")" } else { "Redemarrage en attente : non" }`,
  },
  {
    name: "Microsoft Defender : état et analyse rapide",
    description:
      "Met à jour les signatures, lance une analyse rapide et affiche l'état de la protection et les menaces récentes.",
    platform: "windows",
    shell: "powershell",
    timeoutSeconds: 1800,
    body: `Update-MpSignature -ErrorAction SilentlyContinue
Start-MpScan -ScanType QuickScan
$s = Get-MpComputerStatus
"Protection temps reel : $($s.RealTimeProtectionEnabled)"
"Antivirus actif       : $($s.AntivirusEnabled)"
"Signatures du         : $($s.AntivirusSignatureLastUpdated)"
"Derniere analyse      : $($s.QuickScanEndTime)"
""
"== Menaces des 30 derniers jours =="
$t = Get-MpThreatDetection | Where-Object { $_.InitialDetectionTime -gt (Get-Date).AddDays(-30) }
if ($t) { $t | Format-Table InitialDetectionTime, ThreatID, @{n='Fichier';e={$_.Resources -join ' '}} -AutoSize | Out-String -Width 250 } else { "Aucune." }`,
  },
  {
    name: "État BitLocker",
    description: "Chiffrement et protection de chaque volume, et type de protecteurs en place.",
    platform: "windows",
    shell: "powershell",
    timeoutSeconds: 60,
    body: `Get-BitLockerVolume | ForEach-Object {
  "{0}  chiffrement {1} ({2} %)  protection {3}  protecteurs : {4}" -f $_.MountPoint, $_.VolumeStatus, $_.EncryptionPercentage, $_.ProtectionStatus, (($_.KeyProtector | ForEach-Object KeyProtectorType) -join ', ')
}`,
  },
  {
    name: "Administrateurs locaux",
    description:
      "Membres du groupe Administrateurs local (nom du groupe résolu quelle que soit la langue).",
    platform: "windows",
    shell: "powershell",
    timeoutSeconds: 60,
    body: `$sid = New-Object System.Security.Principal.SecurityIdentifier('S-1-5-32-544')
$group = $sid.Translate([System.Security.Principal.NTAccount]).Value.Split('\\')[-1]
"Groupe : $group"
try {
  Get-LocalGroupMember -SID 'S-1-5-32-544' -ErrorAction Stop | Format-Table Name, ObjectClass, PrincipalSource -AutoSize | Out-String
} catch {
  # Un SID orphelin fait echouer Get-LocalGroupMember : repli sur net localgroup.
  net localgroup "$group"
}`,
  },
  {
    name: "Erreurs système des dernières 24 h",
    description:
      "Événements critiques et erreurs des journaux Système et Application, regroupés par source.",
    platform: "windows",
    shell: "powershell",
    timeoutSeconds: 180,
    body: `$since = (Get-Date).AddHours(-24)
foreach ($log in 'System', 'Application') {
  "== $log =="
  $events = Get-WinEvent -FilterHashtable @{ LogName = $log; Level = 1, 2; StartTime = $since } -ErrorAction SilentlyContinue
  if (-not $events) { "Aucune erreur."; ""; continue }
  $events | Group-Object ProviderName | Sort-Object Count -Descending | Select-Object -First 15 | ForEach-Object {
    $last = $_.Group | Select-Object -First 1
    $msg = ($last.Message -split '\\r?\\n')[0]
    "{0,4} x {1}  (id {2}, dernier {3:dd/MM HH:mm}) {4}" -f $_.Count, $_.Name, $last.Id, $last.TimeCreated, $msg
  }
  ""
}`,
  },
  {
    name: "Débloquer l'impression (spouleur)",
    description: "Arrête le spouleur, vide la file d'attente bloquée et le redémarre.",
    platform: "windows",
    shell: "powershell",
    timeoutSeconds: 120,
    body: `Stop-Service Spooler -Force
Remove-Item "$env:windir\\System32\\spool\\PRINTERS\\*" -Force -ErrorAction SilentlyContinue
Start-Service Spooler
"Spouleur : " + (Get-Service Spooler).Status
Get-Printer | Format-Table Name, PrinterStatus, JobCount -AutoSize | Out-String -Width 200`,
  },
  {
    name: "Forcer les stratégies de groupe (gpupdate)",
    description: "Réapplique les GPO ordinateur et affiche le résumé appliqué.",
    platform: "windows",
    shell: "cmd",
    timeoutSeconds: 300,
    body: `gpupdate /target:computer /force
gpresult /r /scope:computer`,
  },
  {
    name: "Santé système (Linux / macOS)",
    description: "Uptime et charge, mémoire, espace disque, services en échec (Linux).",
    platform: "any",
    shell: "sh",
    timeoutSeconds: 120,
    body: `echo "== Uptime et charge =="
uptime
echo
echo "== Memoire =="
if command -v free >/dev/null 2>&1; then free -h; else vm_stat | head -n 6; fi
echo
echo "== Disques =="
df -hP | awk 'NR == 1 || $1 !~ /^(tmpfs|devtmpfs|overlay|map)/'
echo
if command -v systemctl >/dev/null 2>&1; then
  echo "== Services en echec =="
  systemctl --failed --no-legend --no-pager || true
fi`,
  },
  {
    name: "Nettoyage Linux (paquets et journaux)",
    description:
      "Vide le cache apt / dnf, supprime les paquets inutiles et réduit les journaux systemd à 7 jours.",
    platform: "linux",
    shell: "bash",
    timeoutSeconds: 900,
    body: `set -u
before=$(df -P / | awk 'NR == 2 { print $4 }')
if command -v apt-get >/dev/null 2>&1; then
  apt-get -y autoremove --purge
  apt-get clean
elif command -v dnf >/dev/null 2>&1; then
  dnf -y autoremove
  dnf clean all
fi
if command -v journalctl >/dev/null 2>&1; then journalctl --vacuum-time=7d; fi
after=$(df -P / | awk 'NR == 2 { print $4 }')
echo "Libere sur / : $(( (after - before) / 1024 )) Mo"`,
  },
];

const SEEDED_SETTING = "rmm_script_presets_seeded";
const PRESET_AUTHOR = "Veritas";

/**
 * Adds the presets whose name is not in the library yet (case-insensitive).
 * @param {{ queryable?: { query: Function } }} [options]
 * @returns {Promise<{ created: number, skipped: number }>}
 */
export async function addRmmScriptPresets({ queryable = pool } = {}) {
  const { rows } = await queryable.query(`SELECT lower(trim(name)) AS name FROM v_b_rmm_scripts`);
  const existing = new Set(rows.map((row) => row.name));
  let created = 0;
  for (const preset of RMM_SCRIPT_PRESETS) {
    if (existing.has(preset.name.trim().toLowerCase())) continue;
    await queryable.query(
      `INSERT INTO v_b_rmm_scripts (name, description, shell, platform, body, timeout_seconds, created_by_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        preset.name,
        preset.description,
        preset.shell,
        preset.platform,
        preset.body,
        preset.timeoutSeconds,
        PRESET_AUTHOR,
      ],
    );
    created += 1;
  }
  return { created, skipped: RMM_SCRIPT_PRESETS.length - created };
}

/**
 * First start with the RMM tables: an empty library receives the presets. Runs once per
 * instance (flag in v_b_settings), so a library emptied on purpose stays empty.
 * @param {{ query: Function }} queryable
 * @returns {Promise<number>} number of scripts added
 */
export async function seedRmmScriptPresetsOnce(queryable = pool) {
  const flag = await queryable.query(`SELECT 1 FROM v_b_settings WHERE key = $1`, [SEEDED_SETTING]);
  if (flag.rows.length) return 0;
  const count = await queryable.query(`SELECT COUNT(*)::int AS n FROM v_b_rmm_scripts`);
  const { created } =
    Number(count.rows[0]?.n) === 0 ? await addRmmScriptPresets({ queryable }) : { created: 0 };
  await queryable.query(
    `INSERT INTO v_b_settings (key, value, label, section)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (key) DO NOTHING`,
    [SEEDED_SETTING, new Date().toISOString(), "Scripts RMM prêts à l'emploi chargés", "rmm"],
  );
  return created;
}
