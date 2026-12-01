import type { ComputedRef, InjectionKey } from 'vue';

export const workspaceNavigation: InjectionKey<{
  compact: ComputedRef<boolean>;
  dockable: ComputedRef<boolean>;
  collapsed: ComputedRef<boolean>;
  toggleDock: () => void;
  open: (trigger: HTMLElement) => void;
}> = Symbol('workspace-navigation');
