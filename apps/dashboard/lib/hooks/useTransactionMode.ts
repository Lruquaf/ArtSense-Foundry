/**
 * useTransactionMode Hook (E-7 fix)
 *
 * Single source of truth for transaction mode detection.
 * Uses async detectTransactionMode so UI and handleExecute share the same logic.
 * Avoids mismatch between getTransactionModeSync (UI) and detectTransactionMode (execute).
 */

import { useEffect, useState } from "react";
import { useActiveAccount } from "thirdweb/react";
import { useSafeWallet } from "./useSafeWallet";
import { isSafeSigner } from "../safe/config";
import { detectTransactionMode, getTransactionModeSync } from "../tx-builder/mode-detection";
import type { FunctionDefinition, TransactionMode } from "../tx-builder/types";
import type { ModeDetectionResult } from "../tx-builder/mode-detection";

export interface UseTransactionModeResult {
	/** Mode for UI and useTransactionCard (fallback to sync when resolving) */
	mode: TransactionMode;
	/** Full async result for handleExecute - null while resolving */
	modeDetection: ModeDetectionResult | null;
	/** True until first async detection completes */
	isResolving: boolean;
}

/**
 * Detect transaction mode asynchronously. UI and execute flow use the same result.
 */
export function useTransactionMode(functionDef: FunctionDefinition): UseTransactionModeResult {
	const account = useActiveAccount();
	const { isSafeConnected } = useSafeWallet();
	const isSafeSignerConnected = account?.address ? isSafeSigner(account.address) : false;

	const [modeDetection, setModeDetection] = useState<ModeDetectionResult | null>(null);

	useEffect(() => {
		if (!account?.address) {
			setModeDetection({
				mode: "eoa",
				requiresSafe: functionDef.requiresSafe ?? false,
				canExecute: false,
				error: "Wallet not connected",
			});
			return;
		}

		let cancelled = false;
		setModeDetection(null);

		detectTransactionMode(functionDef.name, account.address).then((result) => {
			if (!cancelled) {
				setModeDetection(result);
			}
		});

		return () => {
			cancelled = true;
		};
	}, [functionDef.name, functionDef.requiresSafe, account?.address]);

	// Fallback for display while resolving (avoids flash)
	const syncMode = getTransactionModeSync(
		functionDef.name,
		account?.address,
		isSafeConnected,
		isSafeSignerConnected
	);
	const mode: TransactionMode = modeDetection?.mode ?? syncMode;
	const isResolving = modeDetection === null;

	return {
		mode,
		modeDetection,
		isResolving,
	};
}
