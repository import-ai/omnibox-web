import { createContext, type ReactNode } from 'react';

import type { UploadFileTransport } from '@/lib/presignedUpload';

export interface HostContent {
  sidebarFooter?: ReactNode;
  about?: ReactNode;
  uploadFile?: UploadFileTransport;
}

export const HostContentContext = createContext<HostContent | undefined>(
  undefined
);
