// Types for the administration UI kit (AdminUi.jsx), used by TypeScript modules.
// Extend it when a TypeScript module needs another component.
import type {
  ChangeEventHandler,
  InputHTMLAttributes,
  ReactElement,
  ReactNode,
  SelectHTMLAttributes,
} from "react";

export type BadgeVariant = "default" | "success" | "muted" | "warn";

export function Badge(props: { children: ReactNode; variant?: BadgeVariant }): ReactElement;

export function Btn(props: {
  children?: ReactNode;
  variant?: string;
  size?: "sm";
  icon?: string;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
  title?: string;
}): ReactElement;

export function BtnIcon(props: {
  icon: string;
  onClick?: () => void;
  disabled?: boolean;
  title?: string;
  variant?: "ghost" | "danger" | string;
}): ReactElement;

export function ConfirmModal(props: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: ReactNode;
  message: ReactNode;
  icon?: string;
  confirmLabel?: string;
  confirmVariant?: string;
  width?: string;
  confirmLoading?: boolean;
}): ReactElement;

export function Field(props: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
  spanFull?: boolean;
}): ReactElement;

export function FormGrid(props: {
  children: ReactNode;
  cols?: number;
  className?: string;
}): ReactElement;

export function Input(props: InputHTMLAttributes<HTMLInputElement>): ReactElement;

export function NumberStepper(props: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  disabled?: boolean;
  ariaLabel?: string;
  block?: boolean;
}): ReactElement;

export function Select(
  props: SelectHTMLAttributes<HTMLSelectElement> & {
    onChange?: ChangeEventHandler<HTMLSelectElement>;
  },
): ReactElement;

export function Switch(props: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
}): ReactElement;

export interface TableColumn<Row> {
  key: string;
  label: ReactNode;
  width?: string;
  render?: (row: Row) => ReactNode;
  sortable?: boolean;
  onSort?: () => void;
  sortIndicator?: ReactNode;
}

export function Table<Row extends { id: string | number }>(props: {
  columns: TableColumn<Row>[];
  rows: Row[];
  emptyMessage?: ReactNode;
  onRowClick?: (row: Row) => void;
}): ReactElement;

export function Modal(props: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  icon?: string;
  eyebrow?: ReactNode;
  subtitle?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  width?: string;
  footerBar?: boolean;
  stacked?: boolean;
}): ReactElement | null;
