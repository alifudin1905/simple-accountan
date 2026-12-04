import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  eventToShortcutString,
  resolveEffectiveShortcuts,
  SHORTCUT_ACTIONS,
} from '../lib/shortcuts.ts';
import { useAppStore } from '../stores/useAppStore.ts';

export function useGlobalShortcuts() {
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const showSnackbar = useAppStore((s) => s.showSnackbar);

  useEffect(() => {
    if (!user) return;

    const effective = resolveEffectiveShortcuts(user.shortcut_json);
    const comboToAction = new Map<string, (typeof SHORTCUT_ACTIONS)[number]>();
    for (const action of SHORTCUT_ACTIONS) {
      if (!action.route) continue;
      const combo = effective[action.key];
      if (combo) comboToAction.set(combo.toUpperCase(), action);
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      const combo = eventToShortcutString(e);
      if (!combo) return;

      const isFunctionKey = /^F\d{1,2}$/.test(combo);
      const hasModifier = e.ctrlKey || e.altKey || e.metaKey;
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      // Ignore plain single-letter shortcuts while typing inside form fields
      if (isEditing && !isFunctionKey && !hasModifier) return;

      const matched = comboToAction.get(combo.toUpperCase());
      if (!matched || !matched.route) return;

      e.preventDefault();
      navigate(matched.route);
      showSnackbar(`Pintasan ${combo}: ${matched.label}`, 'info');
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [user, navigate, showSnackbar]);
}
