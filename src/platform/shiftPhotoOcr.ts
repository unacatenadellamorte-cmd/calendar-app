import { Capacitor, registerPlugin } from '@capacitor/core';
import type { OcrToken } from '@/features/shifts/model/shiftPhoto';

const recognizer = registerPlugin<{ recognize(input: { image: string }): Promise<{ tokens: OcrToken[] }> }>('ShiftPhotoOcr');

export async function recognizeShiftPhoto(image: string): Promise<OcrToken[]> {
  if (!Capacitor.isPluginAvailable('ShiftPhotoOcr')) throw new Error('unavailable');
  const { tokens } = await recognizer.recognize({ image });
  return Array.isArray(tokens) ? tokens.slice(0, 256) : [];
}
