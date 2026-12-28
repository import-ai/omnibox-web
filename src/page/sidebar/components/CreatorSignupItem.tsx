import { Radar } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';

import { SidebarMenuButton, SidebarMenuItem } from '@/components/ui/Sidebar';
import { http } from '@/lib/request';

const refreshMs = 60_000;
const maxTimeoutMs = 2_147_483_647;
const timestamp = z.string().datetime({ offset: true }).transform(Date.parse);
const signupConfig = z.discriminatedUnion('enabled', [
  z.object({
    enabled: z.literal(true),
    url: z
      .string()
      .regex(
        /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.feishu\.cn\/share\/base\/shr[A-Za-z0-9]+$/
      ),
    ends_at: timestamp,
    server_time: timestamp,
  }),
  z.object({
    enabled: z.literal(false),
    retryable: z.boolean().optional(),
    starts_at: timestamp.optional(),
    server_time: timestamp.optional(),
  }),
]);

export function CreatorSignupItem() {
  const { t } = useTranslation();
  const [entry, setEntry] = useState<{ url: string; deadline: number } | null>(
    null
  );

  useEffect(() => {
    let controller: AbortController | undefined;
    let nextCheck: number | undefined;
    let expiry: number | undefined;
    let canRetry = true;

    function cancel() {
      controller?.abort();
      window.clearTimeout(nextCheck);
      window.clearTimeout(expiry);
    }

    function hide() {
      cancel();
      canRetry = true;
      setEntry(null);
    }

    function retryOnce() {
      setEntry(null);
      if (!canRetry || document.visibilityState !== 'visible') return;
      canRetry = false;
      // Leave the expiry timer armed so the retry cannot outlive the campaign.
      nextCheck = window.setTimeout(refresh, refreshMs);
    }

    async function refresh() {
      if (document.visibilityState !== 'visible') return hide();

      // Keep the previous deadline in force while rechecking the server.
      window.clearTimeout(nextCheck);
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      const sentAt = performance.now();
      try {
        const data = await http.get('/config/creator-signup', {
          signal,
          mute: true,
          skipAuthRedirect: true,
          timeout: 10_000,
        });
        if (signal.aborted) return;
        const result = signupConfig.safeParse(data);
        if (!result.success) return hide();
        const config = result.data;
        if (!config.enabled && config.retryable) return retryOnce();
        canRetry = true;
        if (!config.enabled) {
          hide();
          const { starts_at, server_time } = config;
          if (starts_at === undefined || server_time === undefined) return;
          const delay = starts_at - server_time;
          if (delay > 0) {
            nextCheck = window.setTimeout(
              refresh,
              Math.min(delay, maxTimeoutMs)
            );
          }
          return;
        }

        // Use the server's clock and count time in transit against the window.
        const deadline = sentAt + (config.ends_at - config.server_time);
        const remaining = deadline - performance.now();
        if (!Number.isFinite(remaining) || remaining <= 0) return hide();

        setEntry({ url: config.url, deadline });
        window.clearTimeout(expiry);
        if (remaining <= maxTimeoutMs) {
          expiry = window.setTimeout(hide, remaining);
        }
        if (remaining > refreshMs) {
          nextCheck = window.setTimeout(refresh, refreshMs);
        }
      } catch {
        if (!signal.aborted) retryOnce();
      }
    }

    void refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      cancel();
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  if (!entry) return null;

  const checkDeadline = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (performance.now() >= entry.deadline) {
      event.preventDefault();
      setEntry(null);
    }
  };

  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild className="h-(--sidebar-row-height) px-3">
        <a
          href={entry.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-2 text-sidebar-foreground! hover:text-sidebar-accent-foreground!"
          onClick={checkDeadline}
          onAuxClick={checkDeadline}
        >
          <Radar className="size-4 text-muted-foreground" />
          <span className="font-normal">{t('sidebar.creator_signup')}</span>
        </a>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
