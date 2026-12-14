import type { Component } from 'vue';

export interface ExplorerModule {
  id: string;
  label: string;
  modalComponent?: Component;
}
