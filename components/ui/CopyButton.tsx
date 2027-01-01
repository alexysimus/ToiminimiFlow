import React, { useEffect } from 'react';
import { Copy, Check, AlertCircle } from 'lucide-react';

interface CopyButtonProps {
  /** ID of the element whose text (or data-copy-value) should be copied. */
  targetId: string;
  /** Accessible name describing what is being copied (e.g. "Copy IBAN"). */
  label: string;
  /** Optional visible compact text label next to icon. */
  visibleText?: string;
  className?: string;
}

const timers = new WeakMap<HTMLElement, number>();
let lastMessage = '';
let listenersInitialized = false;

const legacyCopy = (text: string): boolean => {
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
};

const reportCopyFeedback = (button: HTMLElement, ok: boolean): void => {
  const tip = button.nextElementSibling as HTMLElement | null;
  const pending = timers.get(button);
  if (pending) window.clearTimeout(pending);

  button.removeAttribute('data-copied');
  button.removeAttribute('data-failed');

  let message = ok ? 'Copied' : 'Copy failed';
  // VoiceOver skips identical consecutive live-region announcements.
  if (message === lastMessage) message += '\u00A0';
  lastMessage = message;

  if (tip) tip.textContent = '';
  void button.offsetWidth;
  button.setAttribute(ok ? 'data-copied' : 'data-failed', '');
  if (tip) {
    requestAnimationFrame(() => {
      tip.textContent = message;
    });
  }

  const timerId = window.setTimeout(() => {
    button.removeAttribute('data-copied');
    button.removeAttribute('data-failed');
    if (tip) tip.textContent = '';
  }, 2000);
  timers.set(button, timerId);
};

const performCopy = async (button: HTMLElement, target: HTMLElement): Promise<void> => {
  const explicitValue = target.getAttribute('data-copy-value');
  const text = explicitValue !== null
    ? explicitValue
    : target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
      ? target.value
      : target.innerText.trim();

  if (!text) return;

  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
    } else if (!legacyCopy(text)) {
      throw new Error('Clipboard unavailable');
    }
    reportCopyFeedback(button, true);
  } catch {
    if (legacyCopy(text)) {
      reportCopyFeedback(button, true);
    } else {
      reportCopyFeedback(button, false);
    }
  }
};

const ensureCopyListeners = (): void => {
  if (listenersInitialized || typeof window === 'undefined') return;
  listenersInitialized = true;

  if ('CommandEvent' in window) {
    document.addEventListener(
      'command',
      (event: Event) => {
        const cmdEvent = event as Event & {
          command?: string;
          source?: HTMLElement | null;
          target?: EventTarget | null;
        };
        if (cmdEvent.command === '--copy' && cmdEvent.source && cmdEvent.target instanceof HTMLElement) {
          void performCopy(cmdEvent.source, cmdEvent.target);
        }
      },
      true
    );
  } else {
    document.addEventListener('click', (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      const origin = event.target instanceof Element ? event.target : null;
      const button = origin?.closest('button[command="--copy"]') as HTMLElement | null;
      if (!button) return;
      const forId = button.getAttribute('commandfor');
      if (!forId) return;
      const target = document.getElementById(forId);
      if (target) void performCopy(button, target);
    });
  }
};

export const CopyButton: React.FC<CopyButtonProps> = ({
  targetId,
  label,
  visibleText,
  className = '',
}) => {
  useEffect(() => {
    ensureCopyListeners();
  }, []);

  const invokerProps = { command: '--copy', commandfor: targetId } as unknown as React.ButtonHTMLAttributes<HTMLButtonElement>;

  return (
    <span className="relative inline-flex items-center shrink-0">
      <button
        type="button"
        {...invokerProps}
        aria-label={visibleText ? undefined : label}
        className={`tf-copy-btn inline-flex items-center justify-center gap-1.5 min-w-[44px] min-h-[44px] px-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-[#003580] focus:outline-none focus:ring-2 focus:ring-[#003580] transition text-xs font-semibold data-[copied]:border-emerald-300 data-[copied]:bg-emerald-50 data-[copied]:text-emerald-700 data-[failed]:border-rose-300 data-[failed]:bg-rose-50 data-[failed]:text-rose-700 ${className}`}
      >
        <span className="tf-icon-copy inline-flex" aria-hidden="true">
          <Copy size={15} />
        </span>
        <span className="tf-icon-check inline-flex" aria-hidden="true">
          <Check size={15} />
        </span>
        <span className="tf-icon-fail inline-flex" aria-hidden="true">
          <AlertCircle size={15} />
        </span>
        {visibleText && <span>{visibleText}</span>}
      </button>
      <span
        role="status"
        className="tf-copy-tip absolute -top-8 right-0 z-20 whitespace-nowrap rounded-lg bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white shadow-sm"
      />
    </span>
  );
};
