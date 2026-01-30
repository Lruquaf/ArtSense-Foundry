SHELL := /bin/bash
-include .env

# =============================================================================
# Fragmented Art / ArtSenseV2 - Makefile (network-agnostic)
#
# Usage examples:
#   make deploy NET=anvil
#   make deploy NET=eth-sepolia
#   make admin NET=eth-sepolia ACTION=sale ENABLE=true
#   make web2purchase NET=eth-sepolia TO=0x.. QTY=3
#
# Backwards compatible aliases kept:
#   make deploy-anvil, admin-anvil, web2purchase-anvil, ...
#   (You can remove aliases later if you want.)
# =============================================================================
# =============================================================================
# ⚠️  IMPORTANT
# =============================================================================
# - eth-mainnet commands are intentionally protected.
# - You MUST pass CONFIRM_MAINNET=true to run any broadcast on mainnet.
# - Mock contracts are hard-blocked on mainnet at script level.
#
# This setup is designed to prevent irreversible mistakes.
# =============================================================================


# -----------------------------------------------------------------------------
# Network selection
# -----------------------------------------------------------------------------
# anvil | eth-sepolia | eth-mainnet
NET ?= anvil

# Local Anvil
ANVIL_RPC_URL ?= http://127.0.0.1:8545
# NOTE: fine to keep for local anvil only
ANVIL_PRIVATE_KEY ?= 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80

# Ethereum Sepolia
ETH_SEPOLIA_RPC_URL ?= 
ETH_SEPOLIA_CHAIN_ID ?= 11155111

# Ethereum Mainnet
ETH_MAINNET_RPC_URL ?= 
ETH_MAINNET_CHAIN_ID ?= 1

# Auth inputs for public networks (recommended: keystore account)
#   cast wallet import artsense-eth-sepolia-deployer --interactive
#   export ETHEREUM_SEPOLIA_ACCOUNT=artsense-eth-sepolia-deployer
ETH_SEPOLIA_ACCOUNT ?= artsense-eth-sepolia-deployer
ETH_SEPOLIA_PRIVATE_KEY ?=

# Ethereum Mainnet (ileride)
# ETH_MAINNET_ACCOUNT ?=
# ETH_MAINNET_PRIVATE_KEY ?=

# -----------------------------------------------------------------------------
# General config
# -----------------------------------------------------------------------------
VERBOSITY ?= -vv

# -----------------------------------------------------------------------------
# Verification (Etherscan only)
# -----------------------------------------------------------------------------
VERIFY ?= false

VERIFY_FLAGS :=
ifeq ($(VERIFY),true)
  VERIFY_FLAGS := --verify
endif

require-verify-key:
ifeq ($(VERIFY),true)
  ifneq ($(NET),anvil)
	@if [ -z "$(ETHERSCAN_API_KEY)" ]; then \
		echo "Missing ETHERSCAN_API_KEY for VERIFY=true on $(NET)"; \
		exit 1; \
	fi
  endif
endif


DEPLOY_SCRIPT_V2_5 ?= script/DeployArtSenseV2Optimized.s.sol:DeployArtSenseV2Optimized

# DevOpsTools deployment name (broadcast kayıtlarındaki isimle aynı olmalı)
DEPLOY_NAME ?= ArtSenseV2

# -----------------------------------------------------------------------------
# Derived vars by NET
# -----------------------------------------------------------------------------

RPC_ALIAS :=
CHAIN_ID_FLAG :=
FORGE_AUTH :=

ifeq ($(NET),anvil)
  RPC_ALIAS := anvil
  CHAIN_ID_FLAG :=
  FORGE_AUTH := --private-key $(ANVIL_PRIVATE_KEY)

else ifeq ($(NET),eth-sepolia)
  RPC_ALIAS := sepolia
  CHAIN_ID_FLAG := --chain-id 11155111
  ifneq ($(strip $(ETH_SEPOLIA_ACCOUNT)),)
    FORGE_AUTH := --account $(ETH_SEPOLIA_ACCOUNT)
  else
    FORGE_AUTH := --private-key $(ETH_SEPOLIA_PRIVATE_KEY)
  endif

else ifeq ($(NET),eth-mainnet)
  RPC_ALIAS := mainnet
  CHAIN_ID_FLAG := --chain-id 1
  ifneq ($(strip $(ETH_MAINNET_ACCOUNT)),)
    FORGE_AUTH := --account $(ETH_MAINNET_ACCOUNT)
  else
    FORGE_AUTH := --private-key $(ETH_MAINNET_PRIVATE_KEY)
  endif

else
  $(error Unknown NET '$(NET)')
endif



# Common forge script runner
# Usage: $(call FORGE_SCRIPT,<script>)
# Normal script runner (NO verify)
FORGE_SCRIPT = forge script $(1) --rpc-url $(RPC_ALIAS) $(CHAIN_ID_FLAG) --broadcast $(FORGE_AUTH) $(VERBOSITY)

# Deploy runner (verify optional)
FORGE_DEPLOY_SCRIPT = forge script $(1) --rpc-url $(RPC_ALIAS) $(CHAIN_ID_FLAG) --broadcast $(FORGE_AUTH) $(VERIFY_FLAGS) $(VERBOSITY)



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
# Authentication guard for public networks
# -----------------------------------------------------------------------------
# Ensures that a valid signing method is configured:
#   - keystore account (--account), OR
#   - raw private key (--private-key)
#
# This check runs automatically for eth-sepolia and eth-mainnet.
#
require-auth:
ifeq ($(NET),eth-sepolia)
	@if [ -z "$(ETH_SEPOLIA_ACCOUNT)" ] && [ -z "$(ETH_SEPOLIA_PRIVATE_KEY)" ]; then \
		echo "Missing ETH_SEPOLIA_ACCOUNT or ETH_SEPOLIA_PRIVATE_KEY for NET=eth-sepolia"; \
		exit 1; \
	fi
endif
ifeq ($(NET),eth-mainnet)
	@if [ -z "$(ETH_MAINNET_ACCOUNT)" ] && [ -z "$(ETH_MAINNET_PRIVATE_KEY)" ]; then \
		echo "Missing ETH_MAINNET_ACCOUNT or ETH_MAINNET_PRIVATE_KEY for NET=eth-mainnet"; \
		exit 1; \
	fi
endif


# -----------------------------------------------------------------------------
# Mainnet safety switch
# -----------------------------------------------------------------------------
# Any broadcast action on eth-mainnet (deploy, admin, interactions) requires:
#   CONFIRM_MAINNET=true
#
# This is a deliberate protection against accidental mainnet transactions.
# Example:
#   make deploy NET=eth-mainnet CONFIRM_MAINNET=true
#
CONFIRM_MAINNET ?= false


# -----------------------------------------------------------------------------
# Guard against accidental eth-mainnet usage
# -----------------------------------------------------------------------------
# If NET=eth-mainnet, this target enforces an explicit confirmation flag.
# Without CONFIRM_MAINNET=true, the command will abort.
#
# This target should be included in:
#   - deploy
#   - admin
#   - all state-changing interaction targets
#
require-mainnet-confirm:

ifeq ($(NET),eth-mainnet)
	@if [ "$(CONFIRM_MAINNET)" != "true" ]; then \
		echo "Refusing to run on eth-mainnet without CONFIRM_MAINNET=true"; \
		echo "Example: make deploy NET=eth-mainnet CONFIRM_MAINNET=true"; \
		exit 1; \
	fi
endif



# -----------------------------------------------------------------------------
# Targets
# -----------------------------------------------------------------------------
.PHONY: \
	help \
	anvil \
	deploy deploy-anvil deploy-eth-sepolia \
	clean-broadcast \
	build test test-unit test-invariant fmt \
	admin admin-anvil admin-eth-sepolia \
	web2purchase refundweb2 payproceeds ownermint deposit withdraw \
	web2purchase-anvil refundweb2-anvil payproceeds-anvil ownermint-anvil deposit-anvil withdraw-anvil \
	web2purchase-eth-sepolia refundweb2-eth-sepolia payproceeds-eth-sepolia ownermint-eth-sepolia deposit-eth-sepolia withdraw-eth-sepolia \
	web2purchase-batch web2purchase-batch-anvil web2purchase-batch-eth-sepolia \
	payproceeds-batch payproceeds-batch-anvil payproceeds-batch-eth-sepolia \
	update-latest-deployment \
	status status-anvil status-eth-sepolia \
	anvil-fastforward \
	happy1-anvil happy2-anvil happy-anvil \
	deploy-usdc-mock

help:
	@echo ""
	@echo "=================================================="
	@echo " Fragmented Art / ArtSenseV2 - Make Targets"
	@echo "=================================================="
	@echo ""
	@echo "NETWORK"
	@echo "  NET=anvil | NET=eth-sepolia | NET=eth-mainnet"
	@echo "  VERIFY=true | VERIFY=false"
	@echo "  Examples:"
	@echo "    make deploy NET=anvil"
	@echo "    make deploy NET=eth-sepolia VERIFY=true"
	@echo "    make admin  NET=eth-sepolia ACTION=sale ENABLE=true"
	@echo ""
	@echo "MAINNET SAFETY"
	@echo "  Any broadcast action on eth-mainnet requires explicit confirmation:"
	@echo "    CONFIRM_MAINNET=true"
	@echo ""
	@echo "  Example:"
	@echo "    make deploy NET=eth-mainnet CONFIRM_MAINNET=true VERIFY=true"
	@echo ""
	@echo "DEPLOY & VERIFY"
	@echo "  Deploys support optional Etherscan verification."
	@echo "  Verification is ONLY performed during deployment."
	@echo ""
	@echo "  Examples:"
	@echo "    make deploy NET=eth-sepolia"
	@echo "    make deploy NET=eth-sepolia VERIFY=true"
	@echo "    make deploy NET=eth-mainnet CONFIRM_MAINNET=true VERIFY=true"
	@echo ""
	@echo "CORE"
	@echo "  make anvil                                   Start anvil at :8545"
	@echo "  make deploy [NET=...]                        Deploy to selected network (broadcast)"
	@echo ""
	@echo "ADMIN (ALL SETTERS IN ONE TARGET)"
	@echo "  make admin [NET=...] ACTION=sale ENABLE=true|false"
	@echo "  make admin [NET=...] ACTION=maxperwallet LIMIT=n"
	@echo "  make admin [NET=...] ACTION=exclude WHO=0x.. EXCLUDED=true|false"
	@echo "  make admin [NET=...] ACTION=paymenttoken TOKEN=0x.."
	@echo "  make admin [NET=...] ACTION=saleqty Q1=n Q2=n"
	@echo "  make admin [NET=...] ACTION=saleprices P1=3.5 P2=5            (USDC, auto converts)"
	@echo "  make admin [NET=...] ACTION=refundparams BPS=250"
	@echo "  make admin [NET=...] ACTION=duedate DUE=timestamp"
	@echo "  make admin [NET=...] ACTION=auctionproceeds PROCEEDS=3.5      (USDC, auto converts)"
	@echo "  make admin [NET=...] ACTION=contracturi CONTRACT_URI='ipfs://...'"
	@echo "  make admin [NET=...] ACTION=tokenuris BASE_URI='ipfs://base/' FINAL_URI='ipfs://final/'"
	@echo "  make admin [NET=...] ACTION=pause PAUSED=true|false"
	@echo ""
	@echo "ACTIONS / INTERACTIONS"
	@echo "  make web2purchase [NET=...] TO=0x.. QTY=n                     purchaseForWeb2User(TO,QTY)"
	@echo "  make refundweb2  [NET=...] TOKEN_ID=n                          refundForWeb2User(TOKEN_ID)"
	@echo "  make payproceeds [NET=...] TOKEN_ID=n ONCHAIN=true|false      payProceeds(TOKEN_ID,ONCHAIN)"
	@echo "  make ownermint   [NET=...] TO=0x.. QTY=n                        ownerMint(TO,QTY)"
	@echo "  make deposit     [NET=...] AMOUNT=10.25                         deposit(AMOUNT USDC, auto converts; script approves if needed)"
	@echo "  make withdraw    [NET=...] TO=0x.. AMOUNT=5.75                  withdraw(TO, AMOUNT USDC, auto converts)"
	@echo ""
	@echo "BATCH (JSON list)"
	@echo "  BATCH_JSON=script/data/purchaseweb2_batch.json make web2purchase-batch [NET=...]"
	@echo "  BATCH_JSON=script/data/payproceeds_batch.json   make payproceeds-batch [NET=...]"
	@echo "  make web2purchase-batch-anvil | web2purchase-batch-eth-sepolia"
	@echo "  make payproceeds-batch-anvil | payproceeds-batch-eth-sepolia"
	@echo ""
	@echo "DEPLOYMENT DATA"
	@echo "  make update-latest-deployment   Regenerate LatestDeployment.json from broadcast/ and out/"
	@echo "  (Runs automatically after make deploy and make deploy-usdc-mock.)"
	@echo ""
	@echo "NOTE"
	@echo "  All admin and interaction commands are state-changing."
	@echo "  On eth-mainnet they require CONFIRM_MAINNET=true."
	@echo ""
	@echo "STATUS / SNAPSHOT"
	@echo "  make status [NET=...]                                           Print a full snapshot"
	@echo "    Optional ENV params (if your Status.s.sol supports them):"
	@echo "      NFT=0x..                Override contract address (otherwise uses most recent deployment)"
	@echo "      WHO=0x..                Also print tokensOfOwner(WHO)"
	@echo "      TOKEN_ID=n              Also print tokenInfo(TOKEN_ID) + tokenURI(TOKEN_ID)"
	@echo "      DUMP_OWNERS=true|false  Dump getAllOwners() (can be heavy)"
	@echo ""
	@echo "E2E (HAPPY PATH - ANVIL ONLY FOR NOW)"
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

deploy: require-auth require-verify-key require-mainnet-confirm
	$(call FORGE_DEPLOY_SCRIPT,$(DEPLOY_SCRIPT_V2_5))
	@$(MAKE) update-latest-deployment

# Backwards-compatible deploy aliases
deploy-anvil:
	@$(MAKE) deploy NET=anvil

deploy-eth-sepolia:
	@$(MAKE) deploy NET=eth-sepolia

clean-broadcast:
	rm -rf broadcast

# -----------------------------------------------------------------------------
# Admin - Single target with ACTION + auto decimal conversions when needed
# Requires script/interactions/Admin.s.sol:Admin
# -----------------------------------------------------------------------------
admin: require-auth require-mainnet-confirm
	$(call REQUIRE,ACTION,Example: make admin NET=$(NET) ACTION=sale ENABLE=true)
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
		--rpc-url $(RPC_ALIAS) $(CHAIN_ID_FLAG) \
		--broadcast $(FORGE_AUTH) \
		$(VERBOSITY)


# Backwards-compatible admin aliases
admin-anvil:
	@$(MAKE) admin NET=anvil ACTION=$(ACTION) ENABLE=$(ENABLE) LIMIT=$(LIMIT) WHO=$(WHO) EXCLUDED=$(EXCLUDED) TOKEN=$(TOKEN) Q1=$(Q1) Q2=$(Q2) P1=$(P1) P2=$(P2) BPS=$(BPS) DUE=$(DUE) PROCEEDS=$(PROCEEDS) CONTRACT_URI=$(CONTRACT_URI) BASE_URI=$(BASE_URI) FINAL_URI=$(FINAL_URI) PAUSED=$(PAUSED)

admin-eth-sepolia:
	@$(MAKE) admin NET=eth-sepolia ACTION=$(ACTION) ENABLE=$(ENABLE) LIMIT=$(LIMIT) WHO=$(WHO) EXCLUDED=$(EXCLUDED) TOKEN=$(TOKEN) Q1=$(Q1) Q2=$(Q2) P1=$(P1) P2=$(P2) BPS=$(BPS) DUE=$(DUE) PROCEEDS=$(PROCEEDS) CONTRACT_URI=$(CONTRACT_URI) BASE_URI=$(BASE_URI) FINAL_URI=$(FINAL_URI) PAUSED=$(PAUSED)

# -----------------------------------------------------------------------------
# Actions / Interactions (network-agnostic)
# -----------------------------------------------------------------------------

# purchaseForWeb2User(TO, QTY)
web2purchase: require-auth require-mainnet-confirm
	$(call REQUIRE,TO,Example: make web2purchase NET=$(NET) TO=0xabc... QTY=3)
	$(call REQUIRE,QTY,Example: make web2purchase NET=$(NET) TO=0xabc... QTY=3)
	TO=$(TO) QTY=$(QTY) \
	$(call FORGE_SCRIPT,script/interactions/PurchaseWeb2.s.sol:PurchaseWeb2)

web2purchase-anvil:
	@$(MAKE) web2purchase NET=anvil TO=$(TO) QTY=$(QTY)

web2purchase-eth-sepolia:
	@$(MAKE) web2purchase NET=eth-sepolia TO=$(TO) QTY=$(QTY)

# refundForWeb2User(TOKEN_ID)
refundweb2: require-auth require-mainnet-confirm
	$(call REQUIRE,TOKEN_ID,Example: make refundweb2 NET=$(NET) TOKEN_ID=7)
	TOKEN_ID=$(TOKEN_ID) \
	$(call FORGE_SCRIPT,script/interactions/RefundWeb2.s.sol:RefundWeb2)

refundweb2-anvil:
	@$(MAKE) refundweb2 NET=anvil TOKEN_ID=$(TOKEN_ID)

refundweb2-eth-sepolia:
	@$(MAKE) refundweb2 NET=eth-sepolia TOKEN_ID=$(TOKEN_ID)

# payProceeds(TOKEN_ID, ONCHAIN)
payproceeds: require-auth require-mainnet-confirm
	$(call REQUIRE,TOKEN_ID,Example: make payproceeds NET=$(NET) TOKEN_ID=0 ONCHAIN=true)
	$(call REQUIRE,ONCHAIN,Example: make payproceeds NET=$(NET) TOKEN_ID=0 ONCHAIN=true)
	TOKEN_ID=$(TOKEN_ID) ONCHAIN=$(ONCHAIN) \
	$(call FORGE_SCRIPT,script/interactions/PayProceeds.s.sol:PayProceeds)

payproceeds-anvil:
	@$(MAKE) payproceeds NET=anvil TOKEN_ID=$(TOKEN_ID) ONCHAIN=$(ONCHAIN)

payproceeds-eth-sepolia:
	@$(MAKE) payproceeds NET=eth-sepolia TOKEN_ID=$(TOKEN_ID) ONCHAIN=$(ONCHAIN)

# -----------------------------------------------------------------------------
# Batch (JSON-driven)
# -----------------------------------------------------------------------------
# BATCH_JSON=script/data/purchaseweb2_batch.json make web2purchase-batch NET=anvil
BATCH_JSON ?= script/data/purchaseweb2_batch.json

web2purchase-batch: require-auth require-mainnet-confirm
	$(call REQUIRE,BATCH_JSON,Example: BATCH_JSON=script/data/purchaseweb2_batch.json make web2purchase-batch NET=anvil)
	BATCH_JSON=$(BATCH_JSON) $(call FORGE_SCRIPT,script/Interactions/PurchaseWeb2Batch.s.sol:PurchaseWeb2Batch)

web2purchase-batch-anvil:
	@$(MAKE) web2purchase-batch NET=anvil BATCH_JSON=$(BATCH_JSON)

web2purchase-batch-eth-sepolia:
	@$(MAKE) web2purchase-batch NET=eth-sepolia BATCH_JSON=$(BATCH_JSON)

# BATCH_JSON=script/data/payproceeds_batch.json make payproceeds-batch NET=anvil
payproceeds-batch: require-auth require-mainnet-confirm
	$(call REQUIRE,BATCH_JSON,Example: BATCH_JSON=script/data/payproceeds_batch.json make payproceeds-batch NET=anvil)
	BATCH_JSON=$(BATCH_JSON) $(call FORGE_SCRIPT,script/Interactions/PayProceedsBatch.s.sol:PayProceedsBatch)

payproceeds-batch-anvil:
	@$(MAKE) payproceeds-batch NET=anvil BATCH_JSON=$(BATCH_JSON)

payproceeds-batch-eth-sepolia:
	@$(MAKE) payproceeds-batch NET=eth-sepolia BATCH_JSON=$(BATCH_JSON)

# -----------------------------------------------------------------------------
# LatestDeployment.json (post-deploy)
# -----------------------------------------------------------------------------
update-latest-deployment:
	node scripts/update-latest-deployment.js

# ownerMint(TO, QTY)
ownermint: require-auth require-mainnet-confirm
	$(call REQUIRE,TO,Example: make ownermint NET=$(NET) TO=0xabc... QTY=2)
	$(call REQUIRE,QTY,Example: make ownermint NET=$(NET) TO=0xabc... QTY=2)
	TO=$(TO) QTY=$(QTY) \
	$(call FORGE_SCRIPT,script/interactions/OwnerMint.s.sol:OwnerMint)

ownermint-anvil:
	@$(MAKE) ownermint NET=anvil TO=$(TO) QTY=$(QTY)

ownermint-eth-sepolia:
	@$(MAKE) ownermint NET=eth-sepolia TO=$(TO) QTY=$(QTY)

# deposit(AMOUNT in USDC)  (script includes approve logic)
deposit: require-auth require-mainnet-confirm
	$(call REQUIRE,AMOUNT,Example: make deposit NET=$(NET) AMOUNT=10.25)
	AMOUNT=$(call TO_USDC,$(AMOUNT)) \
	$(call FORGE_SCRIPT,script/interactions/Deposit.s.sol:Deposit)

deposit-anvil:
	@$(MAKE) deposit NET=anvil AMOUNT=$(AMOUNT)

deposit-eth-sepolia:
	@$(MAKE) deposit NET=eth-sepolia AMOUNT=$(AMOUNT)

# withdraw(TO, AMOUNT in USDC)
withdraw: require-auth require-mainnet-confirm
	$(call REQUIRE,TO,Example: make withdraw NET=$(NET) TO=0xabc... AMOUNT=5.75)
	$(call REQUIRE,AMOUNT,Example: make withdraw NET=$(NET) TO=0xabc... AMOUNT=5.75)
	TO=$(TO) AMOUNT=$(call TO_USDC,$(AMOUNT)) \
	$(call FORGE_SCRIPT,script/interactions/Withdraw.s.sol:Withdraw)

withdraw-anvil:
	@$(MAKE) withdraw NET=anvil TO=$(TO) AMOUNT=$(AMOUNT)

withdraw-eth-sepolia:
	@$(MAKE) withdraw NET=eth-sepolia TO=$(TO) AMOUNT=$(AMOUNT)

# -----------------------------------------------------------------------------
# Status / Snapshot (read-only; no broadcast/auth)
# -----------------------------------------------------------------------------
# NOTE: you can pass optional env vars if Status.s.sol reads them via vm.envOr(...)
# e.g.:
#   make status NET=anvil
#   make status NET=eth-sepolia WHO=0x...            (tokensOfOwner)
#   make status NET=eth-sepolia TOKEN_ID=12          (tokenInfo + tokenURI)
#   make status NET=eth-sepolia DUMP_OWNERS=true     (getAllOwners)
#   make status NET=eth-sepolia NFT=0x...            (override target contract)
status:
	NFT=$(NFT) WHO=$(WHO) TOKEN_ID=$(TOKEN_ID) DUMP_OWNERS=$(DUMP_OWNERS) \
	forge script script/interactions/Status.s.sol:Status \
		--rpc-url $(RPC_ALIAS) $(CHAIN_ID_FLAG) -vv


status-anvil:
	@$(MAKE) status NET=anvil

status-eth-sepolia:
	@$(MAKE) status NET=eth-sepolia

# -----------------------------------------------------------------------------
# E2E Happy Path (ANVIL ONLY for now)
# -----------------------------------------------------------------------------
happy1-anvil:
	forge script script/e2e/HappyPathPart1.s.sol:HappyPath1 \
		--rpc-url $(ANVIL_RPC_URL) --broadcast --private-key $(ANVIL_PRIVATE_KEY) -vv

happy2-anvil:
	forge script script/e2e/HappyPathPart2.s.sol:HappyPath2 \
		--rpc-url $(ANVIL_RPC_URL) --broadcast --private-key $(ANVIL_PRIVATE_KEY) -vv

happy-anvil:
	@echo "== HAPPY PATH (ANVIL) =="
	@echo "1) HappyPath1"
	@$(MAKE) happy1-anvil
	@echo "2) Fastforward (after dueDate)"
	@$(MAKE) anvil-fastforward
	@echo "3) HappyPath2"
	@$(MAKE) happy2-anvil

# -----------------------------------------------------------------------------
# Debug / Time Travel (ANVIL ONLY)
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
	@cast rpc evm_increaseTime $(FF_SECS) --rpc-url "$(ANVIL_RPC_URL)" >/dev/null
	@i=0; while [ $$i -lt $(FF_BLOCKS) ]; do \
		cast rpc evm_mine --rpc-url "$(ANVIL_RPC_URL)" >/dev/null; \
		i=$$((i+1)); \
	done
	@echo "Done. Latest block:"
	@cast block latest --rpc-url "$(ANVIL_RPC_URL)"

# -----------------------------------------------------------------------------
# Dev
# -----------------------------------------------------------------------------

DEPLOY_USDC_MOCK ?= script/DeployUSDCMock.s.sol:DeployUSDCMock

deploy-usdc-mock: require-auth require-verify-key
	$(call FORGE_DEPLOY_SCRIPT,$(DEPLOY_USDC_MOCK))
	@$(MAKE) update-latest-deployment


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
