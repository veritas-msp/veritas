/**
 * Named icon components, all drawn from the bundled Iconify sets (mostly Material Design
 * Icons, like the rest of the app). They replace react-icons (Font Awesome style) so the
 * whole interface shares one icon style.
 *
 * Props follow react-icons: `size` (number in px or CSS length, default 1em), `color`,
 * `className`, `style`, `title`, plus any SVG attribute.
 */
import { Icon } from "@iconify/react";
import type { CSSProperties, SVGProps } from "react";

export interface AppIconProps extends Omit<SVGProps<SVGSVGElement>, "ref"> {
  size?: number | string;
  color?: string;
  title?: string;
  className?: string;
  style?: CSSProperties;
}

function makeIcon(icon: string, displayName: string) {
  function AppIcon({ size = "1em", color, title, ...rest }: AppIconProps) {
    return (
      <Icon
        icon={icon}
        width={size}
        height={size}
        color={color}
        aria-hidden={title ? undefined : true}
        aria-label={title}
        role={title ? "img" : undefined}
        {...(rest as Record<string, unknown>)}
      />
    );
  }
  AppIcon.displayName = displayName;
  return AppIcon;
}

// Navigation & actions
export const AddIcon = makeIcon("mdi:plus", "AddIcon");
export const ArrowLeftIcon = makeIcon("mdi:arrow-left", "ArrowLeftIcon");
export const ChevronDownIcon = makeIcon("mdi:chevron-down", "ChevronDownIcon");
export const ChevronLeftIcon = makeIcon("mdi:chevron-left", "ChevronLeftIcon");
export const ChevronRightIcon = makeIcon("mdi:chevron-right", "ChevronRightIcon");
export const ChevronUpIcon = makeIcon("mdi:chevron-up", "ChevronUpIcon");
export const CloseIcon = makeIcon("mdi:close", "CloseIcon");
export const CloseCircleIcon = makeIcon("mdi:close-circle", "CloseCircleIcon");
export const CheckIcon = makeIcon("mdi:check", "CheckIcon");
export const CheckCircleIcon = makeIcon("mdi:check-circle", "CheckCircleIcon");
export const EditIcon = makeIcon("mdi:pencil-outline", "EditIcon");
export const TrashIcon = makeIcon("mdi:trash-can-outline", "TrashIcon");
export const SearchIcon = makeIcon("mdi:magnify", "SearchIcon");
export const RefreshIcon = makeIcon("mdi:sync", "RefreshIcon");
export const UndoIcon = makeIcon("mdi:undo", "UndoIcon");
export const DownloadIcon = makeIcon("mdi:download", "DownloadIcon");
export const UploadIcon = makeIcon("mdi:upload", "UploadIcon");
export const ExportFileIcon = makeIcon("mdi:file-export-outline", "ExportFileIcon");
export const CsvFileIcon = makeIcon("mdi:file-delimited-outline", "CsvFileIcon");
export const SendIcon = makeIcon("mdi:send-outline", "SendIcon");
export const LinkIcon = makeIcon("mdi:link-variant", "LinkIcon");
export const PlayIcon = makeIcon("mdi:play", "PlayIcon");
export const PauseIcon = makeIcon("mdi:pause", "PauseIcon");
export const FinishFlagIcon = makeIcon("mdi:flag-checkered", "FinishFlagIcon");
export const DragHandleIcon = makeIcon("mdi:drag-vertical", "DragHandleIcon");
export const ListIcon = makeIcon("mdi:format-list-bulleted", "ListIcon");
export const GridIcon = makeIcon("mdi:view-grid-outline", "GridIcon");
export const ColumnsIcon = makeIcon("mdi:view-column-outline", "ColumnsIcon");
export const SortIcon = makeIcon("mdi:unfold-more-horizontal", "SortIcon");
export const SortAscIcon = makeIcon("mdi:menu-up", "SortAscIcon");
export const SortDescIcon = makeIcon("mdi:menu-down", "SortDescIcon");
export const SpinnerIcon = makeIcon("mdi:loading", "SpinnerIcon");
export const CameraIcon = makeIcon("mdi:camera-outline", "CameraIcon");
export const FolderOpenIcon = makeIcon("mdi:folder-open-outline", "FolderOpenIcon");
export const SearchListIcon = makeIcon("mdi:text-search", "SearchListIcon");

// Status
export const InfoIcon = makeIcon("mdi:information-outline", "InfoIcon");
export const HelpIcon = makeIcon("mdi:help-circle-outline", "HelpIcon");
export const AlertCircleIcon = makeIcon("mdi:alert-circle", "AlertCircleIcon");
export const WarningIcon = makeIcon("mdi:alert", "WarningIcon");
export const EyeIcon = makeIcon("mdi:eye-outline", "EyeIcon");
export const EyeOffIcon = makeIcon("mdi:eye-off-outline", "EyeOffIcon");
export const LockIcon = makeIcon("mdi:lock-outline", "LockIcon");
export const KeyIcon = makeIcon("mdi:key-outline", "KeyIcon");
export const ShieldIcon = makeIcon("mdi:shield-outline", "ShieldIcon");
export const ShieldBugIcon = makeIcon("mdi:shield-bug-outline", "ShieldBugIcon");
export const UptimeIcon = makeIcon("mdi:clock-check-outline", "UptimeIcon");
export const ReportIcon = makeIcon("mdi:chart-box-outline", "ReportIcon");
export const GiftIcon = makeIcon("mdi:gift-outline", "GiftIcon");
export const MailIcon = makeIcon("mdi:email-outline", "MailIcon");
export const BuildingIcon = makeIcon("mdi:office-building-outline", "BuildingIcon");

// Infrastructure
export const ServerIcon = makeIcon("mdi:server", "ServerIcon");
export const ServerAltIcon = makeIcon("mdi:server-network", "ServerAltIcon");
export const NetworkIcon = makeIcon("mdi:lan", "NetworkIcon");
export const NetworkCheckIcon = makeIcon("mdi:lan-check", "NetworkCheckIcon");
export const EthernetIcon = makeIcon("mdi:ethernet", "EthernetIcon");
export const RouterIcon = makeIcon("mdi:router-network", "RouterIcon");
export const WifiIcon = makeIcon("mdi:wifi", "WifiIcon");
export const WifiAlertIcon = makeIcon("mdi:wifi-alert", "WifiAlertIcon");
export const GlobeIcon = makeIcon("mdi:web", "GlobeIcon");
export const CloudIcon = makeIcon("mdi:cloud-outline", "CloudIcon");
export const CubeIcon = makeIcon("mdi:cube-outline", "CubeIcon");
export const CpuIcon = makeIcon("mdi:cpu-64-bit", "CpuIcon");
export const MemoryIcon = makeIcon("mdi:memory", "MemoryIcon");
export const HardDiskIcon = makeIcon("mdi:harddisk", "HardDiskIcon");
export const DesktopIcon = makeIcon("mdi:monitor", "DesktopIcon");
export const LaptopIcon = makeIcon("mdi:laptop", "LaptopIcon");

// Brands
export const AppleIcon = makeIcon("mdi:apple", "AppleIcon");
export const WindowsIcon = makeIcon("mdi:microsoft-windows", "WindowsIcon");
export const LinuxIcon = makeIcon("mdi:linux", "LinuxIcon");
export const AwsIcon = makeIcon("mdi:aws", "AwsIcon");
export const AzureIcon = makeIcon("mdi:microsoft-azure", "AzureIcon");
export const GoogleCloudIcon = makeIcon("simple-icons:googlecloud", "GoogleCloudIcon");
export const OvhIcon = makeIcon("simple-icons:ovh", "OvhIcon");
export const CloudflareIcon = makeIcon("simple-icons:cloudflare", "CloudflareIcon");
export const FastlyIcon = makeIcon("simple-icons:fastly", "FastlyIcon");
export const AkamaiIcon = makeIcon("simple-icons:akamai", "AkamaiIcon");
