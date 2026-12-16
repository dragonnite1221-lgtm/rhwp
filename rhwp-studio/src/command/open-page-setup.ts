import type { CommandServices } from './types';
import { PageSetupDialog } from '@/ui/page-setup-dialog';

/** Both the File menu and F7 must use the live editor position, including table cells. */
export function openPageSetup(services: CommandServices): void {
  const sectionIndex = services.getInputHandler()?.getPosition().sectionIndex;
  if (sectionIndex === undefined || !Number.isInteger(sectionIndex) || sectionIndex < 0) {
    alert('편집할 구역을 확인하지 못했습니다. 본문이나 표에 커서를 놓고 다시 열어 주세요.');
    return;
  }
  new PageSetupDialog(services.wasm, services.eventBus, sectionIndex).show();
}
