import { useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR =
	'button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

export default function useFeedbackDialogFocus({
	dialogRef,
	onClose,
	closeDisabled = false,
	enabled = true,
	restoreFocusElement = null,
}) {
	const previousFocusRef = useRef(null);

	useEffect(() => {
		if (!enabled) return undefined;
		previousFocusRef.current = restoreFocusElement || document.activeElement;
		const firstFocusable = dialogRef.current?.querySelector(FOCUSABLE_SELECTOR);
		firstFocusable?.focus();
		return () => {
			if (previousFocusRef.current instanceof HTMLElement && document.contains(previousFocusRef.current)) {
				previousFocusRef.current.focus();
			}
		};
	}, [dialogRef, enabled, restoreFocusElement]);

	useEffect(() => {
		if (!enabled) return undefined;
		const handleKeyDown = (event) => {
			if (event.key === 'Escape' && !closeDisabled) {
				onClose();
				return;
			}
			if (event.key !== 'Tab' || !dialogRef.current) return;
			const focusable = [...dialogRef.current.querySelectorAll(FOCUSABLE_SELECTOR)];
			if (!focusable.length) {
				event.preventDefault();
				return;
			}
			const first = focusable[0];
			const last = focusable[focusable.length - 1];
			if (event.shiftKey && document.activeElement === first) {
				event.preventDefault();
				last.focus();
			} else if (!event.shiftKey && document.activeElement === last) {
				event.preventDefault();
				first.focus();
			}
		};
		document.addEventListener('keydown', handleKeyDown);
		return () => {
			document.removeEventListener('keydown', handleKeyDown);
		};
	}, [closeDisabled, dialogRef, enabled, onClose]);
}
