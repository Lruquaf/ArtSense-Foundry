# =============================================================================
# Root Makefile: delegates all targets to foundry/Makefile.
# Run from repo root:  make deploy NET=anvil   =>  make -C foundry deploy (env passed)
# Or run from foundry/:  cd foundry && make deploy NET=anvil
# =============================================================================
# Export so sub-make in foundry/ receives NET, ACTION, TO, QTY, etc.
export NET VERIFY CONFIRM_MAINNET
export ACTION ENABLE LIMIT WHO EXCLUDED TOKEN Q1 Q2 P1 P2 BPS DUE PROCEEDS CONTRACT_URI BASE_URI FINAL_URI PAUSED
export TO QTY TOKEN_ID ONCHAIN AMOUNT FF_SECS FF_BLOCKS NFT DUMP_OWNERS

.PHONY: default
default:
	@$(MAKE) -C foundry help

%:
	@$(MAKE) -C foundry $@
