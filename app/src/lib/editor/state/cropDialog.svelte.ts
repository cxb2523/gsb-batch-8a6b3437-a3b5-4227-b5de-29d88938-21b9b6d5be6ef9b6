import type { CropRect } from "#lib/tauri/bindings.ts";

export interface CropRequest {
  title: string;
  src: string;
  initial: CropRect | null;
  /**
   * Mirrors the preview already carries. The crop rectangle is always edited
   * in displayed space (the picture as it appears on the page), so a mirrored
   * image is shown mirrored here and the rectangles line up with the renderer.
   */
  flipX?: boolean;
  flipY?: boolean;
  onApply: (crop: CropRect | null) => void;
}

class CropDialogState {
  current = $state<CropRequest>();

  open(req: CropRequest) {
    this.current = req;
  }

  close() {
    this.current = undefined;
  }
}

export const cropDialog = new CropDialogState();
