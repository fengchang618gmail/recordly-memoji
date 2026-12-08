import { useCallback, useState } from "react";

const GUIDE_KEY = "memoji.first-run-guide.v1";

export function useMemojiGuideVisibility() {
	const [open, setOpen] = useState(() => {
		try {
			return window.localStorage.getItem(GUIDE_KEY) !== "collapsed";
		} catch {
			return true;
		}
	});
	const collapse = useCallback(() => {
		setOpen(false);
		// Unmounting the card under the cursor need not dispatch mouseleave.
		window.electronAPI?.hudOverlaySetIgnoreMouse?.(true);
		try {
			window.localStorage.setItem(GUIDE_KEY, "collapsed");
		} catch {
			// The current session still respects the user's choice.
		}
	}, []);
	const expand = useCallback(() => {
		setOpen(true);
		window.electronAPI?.hudOverlaySetIgnoreMouse?.(false);
		try {
			window.localStorage.removeItem(GUIDE_KEY);
		} catch {
			// The current session can still display the guide.
		}
	}, []);
	return { open, collapse, expand };
}
