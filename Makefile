SHELL := /bin/bash
-include .env

# -----------------------------------------------------------------------------
# Config
# -----------------------------------------------------------------------------
ANVIL_RPC ?= http://127.0.0.1:8545
ANVIL_PRIVATE_KEY ?= 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
VERBOSITY ?= -vv

DEPLOY_SCRIPT_V2_5 ?= script/DeployArtSenseV2Optimized.s.sol:DeployArtSenseV2Optimized

# DevOpsTools deployment name (broadcast kayıtlarındaki isimle aynı olmalı)
DEPLOY_NAME ?= ArtSenseV2

# Common forge script runner
# Usage: $(call FORGE_SCRIPT,<script>,<rpc>,<pk>)
FORGE_SCRIPT = forge script $(1) --rpc-url $(2) --broadcast --private-key $(3) $(VERBOSITY)

# -----------------------------------------------------------------------------
# Decimal helpers
# -----------------------------------------------------------------------------
USDC_DECIMALS ?= 6

# Convert a human decimal string to base units with N decimals.
# Example: $(call TO_UNITS,10.5,6) -> 10500000
define TO_UNITS
$(shell python3 -c 'from decimal import Decimal, getcontext; import sys; getcontext().prec=80; \
amt=Decimal(sys.argv[1]); dec=int(sys.argv[2]); \
print(int(amt * (Decimal(10) ** dec)))' "$(1)" "$(2)")
endef

# Convenience for USDC
TO_USDC = $(call TO_UNITS,$(1),$(USDC_DECIMALS))

# -----------------------------------------------------------------------------
# Helpers
# -----------------------------------------------------------------------------
define REQUIRE
	@if [ -z "$($(1))" ]; then echo "Missing $(1). $(2)"; exit 1; fi
endef

# -----------------------------------------------------------------------------
# Targets
# -----------------------------------------------------------------------------
.PHONY: \
	help \
	anvil deploy-anvil clean-broadcast \
	build test test-unit test-invariant fmt \
	admin-anvil \
	web2purchase-anvil refundweb2-anvil payproceeds-anvil ownermint-anvil deposit-anvil withdraw-anvil \
	status-anvil \
	anvil-fastforward \
	happy1-anvil happy2-anvil happy-anvil

help:
	@echo ""
	@echo "=================================================="
	@echo " Fragmented Art / ArtSenseV2 - Make Targets"
	@echo "=================================================="
	@echo ""
	@echo "CORE"
	@echo "  make anvil                                   Start anvil at :8545"
	@echo "  make deploy-anvil                            Deploy to anvil (broadcast)"
	@echo ""
	@echo "ADMIN (ALL SETTERS IN ONE TARGET)"
	@echo "  make admin-anvil ACTION=sale ENABLE=true|false"
	@echo "  make admin-anvil ACTION=maxperwallet LIMIT=n"
	@echo "  make admin-anvil ACTION=exclude WHO=0x.. EXCLUDED=true|false"
	@echo "  make admin-anvil ACTION=paymenttoken TOKEN=0x.."
	@echo "  make admin-anvil ACTION=saleqty Q1=n Q2=n"
	@echo "  make admin-anvil ACTION=saleprices P1=3.5 P2=5            (USDC, auto converts)"
	@echo "  make admin-anvil ACTION=refundparams BPS=250"
	@echo "  make admin-anvil ACTION=duedate DUE=timestamp"
	@echo "  make admin-anvil ACTION=auctionproceeds PROCEEDS=3.5      (USDC, auto converts)"
	@echo "  make admin-anvil ACTION=contracturi CONTRACT_URI='ipfs://...'"
	@echo "  make admin-anvil ACTION=tokenuris BASE_URI='ipfs://base/' FINAL_URI='ipfs://final/'"
	@echo "  make admin-anvil ACTION=pause PAUSED=true|false"
	@echo ""
	@echo "ACTIONS / INTERACTIONS"
	@echo "  make web2purchase-anvil TO=0x.. QTY=n                     purchaseForWeb2User(TO,QTY)"
	@echo "  make refundweb2-anvil TOKEN_ID=n                          refundForWeb2User(TOKEN_ID)"
	@echo "  make payproceeds-anvil TOKEN_ID=n ONCHAIN=true|false      payProceeds(TOKEN_ID,ONCHAIN)"
	@echo "  make ownermint-anvil TO=0x.. QTY=n                        ownerMint(TO,QTY)"
	@echo "  make deposit-anvil AMOUNT=10.25                           deposit(AMOUNT USDC, auto converts; script approves if needed)"
	@echo "  make withdraw-anvil TO=0x.. AMOUNT=5.75                   withdraw(TO, AMOUNT USDC, auto converts)"
	@echo ""
	@echo "STATUS / SNAPSHOT"
	@echo "  make status-anvil                                           Print a full snapshot"
	@echo "    Optional ENV params (if your Status.s.sol supports them):"
	@echo "      NFT=0x..                Override contract address (otherwise uses most recent deployment)"
	@echo "      WHO=0x..                Also print tokensOfOwner(WHO)"
	@echo "      TOKEN_ID=n              Also print tokenInfo(TOKEN_ID) + tokenURI(TOKEN_ID)"
	@echo "      DUMP_OWNERS=true|false  Dump getAllOwners() (can be heavy)"
	@echo ""
	@echo "E2E (HAPPY PATH - 2 PARTS, NO TRY/CATCH)"
	@echo "  make happy1-anvil                               Part1: sales + refunds (NO time travel)"
	@echo "  make anvil-fastforward [FF_SECS=n] [FF_BLOCKS=n] Fast-forward time and mine blocks (default: +10y, 10 blocks)"
	@echo "  make happy2-anvil                               Part2: proceeds + deposit + pay + withdraw (requires after dueDate)"
	@echo "  make happy-anvil                                Run Part1 -> fastforward -> Part2"
	@echo ""
	@echo "DEV"
	@echo "  make build                                     Build"
	@echo "  make test                                      Run all tests"
	@echo "  make test-unit                                 Unit tests"
	@echo "  make test-invariant                            Invariant tests"
	@echo "  make fmt                                       Format"
	@echo "  make clean-broadcast                           Remove broadcast/ artifacts"
	@echo ""

# -----------------------------------------------------------------------------
# Core
# -----------------------------------------------------------------------------
anvil:
	anvil -p 8545

deploy-anvil:
	$(call FORGE_SCRIPT,$(DEPLOY_SCRIPT_V2_5),$(ANVIL_RPC),$(ANVIL_PRIVATE_KEY))

clean-broadcast:
	rm -rf broadcast

# -----------------------------------------------------------------------------
# Admin - Single target with ACTION + auto decimal conversions when needed
# Requires script/interactions/Admin.s.sol:Admin
# -----------------------------------------------------------------------------
admin-anvil:
	$(call REQUIRE,ACTION,Example: make admin-anvil ACTION=sale ENABLE=true)
	@set -euo pipefail; \
	ACTION="$(ACTION)"; \
	export ACTION; \
	case "$$ACTION" in \
		sale) \
			: "$${ENABLE:?Missing ENABLE (true/false)}"; \
			export ENABLE="$(ENABLE)"; \
			;; \
		maxperwallet) \
			: "$${LIMIT:?Missing LIMIT}"; \
			export LIMIT="$(LIMIT)"; \
			;; \
		exclude) \
			: "$${WHO:?Missing WHO}"; \
			: "$${EXCLUDED:?Missing EXCLUDED (true/false)}"; \
			export WHO="$(WHO)"; \
			export EXCLUDED="$(EXCLUDED)"; \
			;; \
		paymenttoken) \
			: "$${TOKEN:?Missing TOKEN}"; \
			export TOKEN="$(TOKEN)"; \
			;; \
		saleqty) \
			: "$${Q1:?Missing Q1}"; \
			: "$${Q2:?Missing Q2}"; \
			export Q1="$(Q1)"; \
			export Q2="$(Q2)"; \
			;; \
		saleprices) \
			: "$${P1:?Missing P1 (USDC, e.g. 3.5)}"; \
			: "$${P2:?Missing P2 (USDC, e.g. 5)}"; \
			export P1="$(call TO_USDC,$(P1))"; \
			export P2="$(call TO_USDC,$(P2))"; \
			;; \
		refundparams) \
			: "$${BPS:?Missing BPS}"; \
			export BPS="$(BPS)"; \
			;; \
		duedate) \
			: "$${DUE:?Missing DUE (timestamp)}"; \
			export DUE="$(DUE)"; \
			;; \
		auctionproceeds) \
			: "$${PROCEEDS:?Missing PROCEEDS (USDC, e.g. 3 or 3.5)}"; \
			export PROCEEDS="$(call TO_USDC,$(PROCEEDS))"; \
			;; \
		contracturi) \
			: "$${CONTRACT_URI:?Missing CONTRACT_URI}"; \
			export CONTRACT_URI="$(CONTRACT_URI)"; \
			;; \
		tokenuris) \
			: "$${BASE_URI:?Missing BASE_URI}"; \
			: "$${FINAL_URI:?Missing FINAL_URI}"; \
			export BASE_URI="$(BASE_URI)"; \
			export FINAL_URI="$(FINAL_URI)"; \
			;; \
		pause) \
			: "$${PAUSED:?Missing PAUSED (true/false)}"; \
			export PAUSED="$(PAUSED)"; \
			;; \
		*) \
			echo "Unknown ACTION: $$ACTION"; \
			echo "Valid ACTIONs: sale, maxperwallet, exclude, paymenttoken, saleqty, saleprices, refundparams, duedate, auctionproceeds, contracturi, tokenuris, pause"; \
			exit 1; \
			;; \
	esac; \
	forge script script/interactions/Admin.s.sol:Admin \
		--rpc-url "$(ANVIL_RPC)" \
		--broadcast \
		--private-key "$(ANVIL_PRIVATE_KEY)" \
		$(VERBOSITY)

# -----------------------------------------------------------------------------
# Actions / Interactions (Anvil)
# -----------------------------------------------------------------------------

# purchaseForWeb2User(TO, QTY)
web2purchase-anvil:
	$(call REQUIRE,TO,Example: make web2purchase-anvil TO=0xabc... QTY=3)
	$(call REQUIRE,QTY,Example: make web2purchase-anvil TO=0xabc... QTY=3)
	TO=$(TO) QTY=$(QTY) \
	$(call FORGE_SCRIPT,script/interactions/PurchaseWeb2.s.sol:PurchaseWeb2,$(ANVIL_RPC),$(ANVIL_PRIVATE_KEY))

# refundForWeb2User(TOKEN_ID)
refundweb2-anvil:
	$(call REQUIRE,TOKEN_ID,Example: make refundweb2-anvil TOKEN_ID=7)
	TOKEN_ID=$(TOKEN_ID) \
	$(call FORGE_SCRIPT,script/interactions/RefundWeb2.s.sol:RefundWeb2,$(ANVIL_RPC),$(ANVIL_PRIVATE_KEY))

# payProceeds(TOKEN_ID, ONCHAIN)
payproceeds-anvil:
	$(call REQUIRE,TOKEN_ID,Example: make payproceeds-anvil TOKEN_ID=0 ONCHAIN=true)
	$(call REQUIRE,ONCHAIN,Example: make payproceeds-anvil TOKEN_ID=0 ONCHAIN=true)
	TOKEN_ID=$(TOKEN_ID) ONCHAIN=$(ONCHAIN) \
	$(call FORGE_SCRIPT,script/interactions/PayProceeds.s.sol:PayProceeds,$(ANVIL_RPC),$(ANVIL_PRIVATE_KEY))

# ownerMint(TO, QTY)
ownermint-anvil:
	$(call REQUIRE,TO,Example: make ownermint-anvil TO=0xabc... QTY=2)
	$(call REQUIRE,QTY,Example: make ownermint-anvil TO=0xabc... QTY=2)
	TO=$(TO) QTY=$(QTY) \
	$(call FORGE_SCRIPT,script/interactions/OwnerMint.s.sol:OwnerMint,$(ANVIL_RPC),$(ANVIL_PRIVATE_KEY))

# deposit(AMOUNT in USDC)  (script includes approve logic)
deposit-anvil:
	$(call REQUIRE,AMOUNT,Example: make deposit-anvil AMOUNT=10.25)
	AMOUNT=$(call TO_USDC,$(AMOUNT)) \
	$(call FORGE_SCRIPT,script/interactions/Deposit.s.sol:Deposit,$(ANVIL_RPC),$(ANVIL_PRIVATE_KEY))

# withdraw(TO, AMOUNT in USDC)
withdraw-anvil:
	$(call REQUIRE,TO,Example: make withdraw-anvil TO=0xabc... AMOUNT=5.75)
	$(call REQUIRE,AMOUNT,Example: make withdraw-anvil TO=0xabc... AMOUNT=5.75)
	TO=$(TO) AMOUNT=$(call TO_USDC,$(AMOUNT)) \
	$(call FORGE_SCRIPT,script/interactions/Withdraw.s.sol:Withdraw,$(ANVIL_RPC),$(ANVIL_PRIVATE_KEY))

# -----------------------------------------------------------------------------
# Status / Snapshot
# NOTE: you can pass optional env vars if Status.s.sol reads them via vm.envOr(...)
# e.g.:
#   make status-anvil
#   make status-anvil WHO=0x...            (tokensOfOwner)
#   make status-anvil TOKEN_ID=12          (tokenInfo + tokenURI)
#   make status-anvil DUMP_OWNERS=true     (getAllOwners)
#   make status-anvil NFT=0x...            (override target contract)
# -----------------------------------------------------------------------------
status-anvil:
	NFT=$(NFT) WHO=$(WHO) TOKEN_ID=$(TOKEN_ID) DUMP_OWNERS=$(DUMP_OWNERS) \
	forge script script/interactions/Status.s.sol:Status \
		--rpc-url $(ANVIL_RPC) -vv

# -----------------------------------------------------------------------------
# E2E Happy Path
# -----------------------------------------------------------------------------
happy1-anvil:
	forge script script/e2e/HappyPathPart1.s.sol:HappyPath1 \
		--rpc-url $(ANVIL_RPC) --broadcast --private-key $(ANVIL_PRIVATE_KEY) -vv

happy2-anvil:
	forge script script/e2e/HappyPathPart2.s.sol:HappyPath2 \
		--rpc-url $(ANVIL_RPC) --broadcast --private-key $(ANVIL_PRIVATE_KEY) -vv

happy-anvil:
	@echo "== HAPPY PATH (ANVIL) =="
	@echo "1) HappyPath1"
	@$(MAKE) happy1-anvil
	@echo "2) Fastforward (after dueDate)"
	@$(MAKE) anvil-fastforward
	@echo "3) HappyPath2"
	@$(MAKE) happy2-anvil

# -----------------------------------------------------------------------------
# Debug / Time Travel
# -----------------------------------------------------------------------------
# Fast-forward anvil time and mine blocks.
# Defaults: +10 years (315360000 seconds) + 10 blocks
# Usage:
#   make anvil-fastforward
#   make anvil-fastforward FF_SECS=3600 FF_BLOCKS=5
FF_SECS ?= 315360000
FF_BLOCKS ?= 10

anvil-fastforward:
	@echo "Fast-forwarding anvil time by $(FF_SECS)s and mining $(FF_BLOCKS) blocks..."
	@cast rpc evm_increaseTime $(FF_SECS) --rpc-url "$(ANVIL_RPC)" >/dev/null
	@i=0; while [ $$i -lt $(FF_BLOCKS) ]; do \
		cast rpc evm_mine --rpc-url "$(ANVIL_RPC)" >/dev/null; \
		i=$$((i+1)); \
	done
	@echo "Done. Latest block:"
	@cast block latest --rpc-url "$(ANVIL_RPC)"

# -----------------------------------------------------------------------------
# Dev
# -----------------------------------------------------------------------------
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
