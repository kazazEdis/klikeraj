import type {Board, Counter, Workspace} from './model';

export type Panel =
  | 'Boards'
  | 'Focus'
  | 'Logbook'
  | 'Counter options'
  | 'Settings'
  | 'History'
  | 'Export & import'
  | 'New counter'
  | 'Edit counter'
  | 'Set value';
export type Edit = (
  operation: (board: Board, data: Workspace) => unknown,
  message?: string,
  remember?: boolean,
) => void;
export type Open = (panel: Panel, counter?: Counter) => void;
export type Change = (
  counter: Counter,
  direction: -1 | 0 | 1,
  batch?: number,
) => void;
export interface Controls {
  b: Board;
  edit: Edit;
  open: Open;
  change: Change;
  undo: () => void;
  canUndo: boolean;
}
export interface PanelProps {
  data: Workspace;
  b: Board;
  item?: Counter;
  panel: Panel | '';
  edit: Edit;
  close: () => void;
  search: (query: string) => void;
}

declare module 'react' {
  interface CSSProperties {
    '--tone'?: string;
    '--digits'?: number;
  }
}
