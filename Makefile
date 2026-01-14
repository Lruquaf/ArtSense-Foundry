SHELL := /bin/bash
-include .env

# -----------------------------------------------------------------------------
# Config
# -----------------------------------------------------------------------------
ANVIL_RPC ?= http://127.0.0.1:8545
ANVIL_PRIVATE_KEY ?= 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
VERBOSITY ?= -vvvv

DEPLOY_SCRIPT_V2_5 ?= script/DeployArtSenseV2Optimized.s.sol:DeployArtSenseV2Optimized

# DevOpsTools deployment name (broadcast kayıtlarındaki isimle aynı olmalı)
DEPLOY_NAME ?= ArtSenseV2Optimized

# Common forge script runner
# Usage: $(call FORGE_SCRIPT,<script>,<rpc>,<pk>)
FORGE_SCRIPT = forge script $(1) --rpc-url $(2) --broadcast --private-key $(3) $(VERBOSITY)

# -----------------------------------------------------------------------------
# Helpers
# -----------------------------------------------------------------------------
define REQUIRE
	@if [ -z "$($(1))" ]; then echo "Missing $(1). $(2)"; exit 1; fi
endef

# -----------------------------------------------------------------------------
# Targets
# -----------------------------------------------------------------------------
.PHONY: help anvil deploy-anvil clean-broadcast build test test-unit fmt \
        sale-anvil proceeds-set-anvil exclude-anvil payproceeds-anvil

help:
	@echo ""
	@echo "Targets:"
	@echo "  make anvil                                   Start anvil"
	@echo "  make deploy-anvil                            Deploy to anvil (broadcast)"
	@echo ""
	@echo "  make sale-anvil ENABLE=true|false            setSaleEnabled(ENABLE)"
	@echo "  make proceeds-set-anvil PROCEEDS=...         setAuctionProceeds(PROCEEDS)"
	@echo "  make exclude-anvil WHO=0x.. EXCLUDED=bool    setWalletLimitExcludedWallet(WHO,EXCLUDED)"
	@echo "  make payproceeds-anvil TOKEN_ID=n ONCHAIN=bool  payProceeds(TOKEN_ID,ONCHAIN)"
	@echo ""
	@echo "  make clean-broadcast                         Remove broadcast/ artifacts"
	@echo "  make build                                   Build"
	@echo "  make test                                    Tests"
	@echo "  make test-unit                               Unit tests"
	@echo "  make fmt                                     Format"
	@echo ""

anvil:
	anvil -p 8545

deploy-anvil:
	$(call FORGE_SCRIPT,$(DEPLOY_SCRIPT_V2_5),$(ANVIL_RPC),$(ANVIL_PRIVATE_KEY))

# -----------------------------------------------------------------------------
# Interactions (Anvil) - single target per boolean action
# -----------------------------------------------------------------------------

# setSaleEnabled(ENABLE)
sale-anvil:
	$(call REQUIRE,ENABLE,Example: make sale-anvil ENABLE=true)
	SALE_ENABLED=$(ENABLE) $(call FORGE_SCRIPT,script/interactions/SetSaleEnabled.s.sol:SetSaleEnabled,$(ANVIL_RPC),$(ANVIL_PRIVATE_KEY))

# setAuctionProceeds(PROCEEDS)
# PROCEEDS örn: 3 USDC => 3000000 (6 decimals)
proceeds-set-anvil:
	$(call REQUIRE,PROCEEDS,Example: make proceeds-set-anvil PROCEEDS=3000000)
	PROCEEDS=$(PROCEEDS) $(call FORGE_SCRIPT,script/interactions/SetAuctionProceeds.s.sol:SetAuctionProceeds,$(ANVIL_RPC),$(ANVIL_PRIVATE_KEY))

# setWalletLimitExcludedWallet(WHO, EXCLUDED)
exclude-anvil:
	$(call REQUIRE,WHO,Example: make exclude-anvil WHO=0xabc... EXCLUDED=true)
	$(call REQUIRE,EXCLUDED,Example: make exclude-anvil WHO=0xabc... EXCLUDED=true)
	WHO=$(WHO) EXCLUDED=$(EXCLUDED) $(call FORGE_SCRIPT,script/interactions/SetExcludedAddress.s.sol:SetExcludedAddress,$(ANVIL_RPC),$(ANVIL_PRIVATE_KEY))

# payProceeds(TOKEN_ID, ONCHAIN)
payproceeds-anvil:
	$(call REQUIRE,TOKEN_ID,Example: make payproceeds-anvil TOKEN_ID=7 ONCHAIN=true)
	$(call REQUIRE,ONCHAIN,Example: make payproceeds-anvil TOKEN_ID=7 ONCHAIN=true)
	TOKEN_ID=$(TOKEN_ID) ONCHAIN=$(ONCHAIN) $(call FORGE_SCRIPT,script/interactions/PayProceeds.s.sol:PayProceeds,$(ANVIL_RPC),$(ANVIL_PRIVATE_KEY))

# -----------------------------------------------------------------------------
# Misc
# -----------------------------------------------------------------------------
clean-broadcast:
	rm -rf broadcast

build:
	forge build

test:
	forge test -vvv

test-unit:
	forge test --match-path "test/unit/ArtSenseV2Optimized/*.t.sol"

test-invariant:
	forge test --match-path "test/invariant/ArtSenseV2Optimized/Invariant.t.sol"

fmt:
	forge fmt
