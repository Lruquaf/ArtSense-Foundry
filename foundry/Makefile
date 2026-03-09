SHELL := /bin/bash
-include .env

# =============================================================================
# Fragmented Art / ArtSenseV3 - Makefile (network-agnostic)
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
# Local Anvil (default keys)
ANVIL_ADMIN_PRIVATE_KEY ?= 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
ANVIL_OP_PRIVATE_KEY    ?= 0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d



# Ethereum Sepolia
ETH_SEPOLIA_RPC_URL ?= 
ETH_SEPOLIA_CHAIN_ID ?= 11155111

# Ethereum Mainnet
ETH_MAINNET_RPC_URL ?= 
ETH_MAINNET_CHAIN_ID ?= 1

# -----------------------------------------------------------------------------
# Role-based signer selection
# -----------------------------------------------------------------------------
ROLE ?= admin   # admin | op

# Sepolia keystore accounts
SEPOLIA_ADMIN_ACCOUNT ?= artsense-eth-sepolia-deployer
SEPOLIA_OP_ACCOUNT    ?= artsense-eth-sepolia-operator

# Optional: raw private keys fallback (if you don't want keystore)
SEPOLIA_ADMIN_PRIVATE_KEY ?=
SEPOLIA_OP_PRIVATE_KEY    ?=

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


DEPLOY_SCRIPT_V3 ?= script/DeployArtSenseV3.s.sol:DeployArtSenseV3

# DevOpsTools deployment name (broadcast kayıtlarındaki isimle aynı olmalı)
DEPLOY_NAME ?= ArtSenseV3

# -----------------------------------------------------------------------------
# Derived vars by NET
# -----------------------------------------------------------------------------

RPC_ALIAS :=
CHAIN_ID_FLAG :=
FORGE_AUTH :=

ROLE := $(strip $(ROLE))

ifeq ($(NET),anvil)
  RPC_ALIAS := anvil
  CHAIN_ID_FLAG :=
  ifeq ($(ROLE),admin)
    FORGE_AUTH := --private-key $(ANVIL_ADMIN_PRIVATE_KEY)
  else ifeq ($(ROLE),op)
    FORGE_AUTH := --private-key $(ANVIL_OP_PRIVATE_KEY)
  else
    $(error Unknown ROLE '$(ROLE)'. Use admin|op)
  endif

else ifeq ($(NET),eth-sepolia)
  RPC_ALIAS := sepolia
  CHAIN_ID_FLAG := --chain-id 11155111
  ifeq ($(ROLE),admin)
    FORGE_AUTH := --account $(SEPOLIA_ADMIN_ACCOUNT)
  else ifeq ($(ROLE),op)
    FORGE_AUTH := --account $(SEPOLIA_OP_ACCOUNT)
  else
    $(error Unknown ROLE '$(ROLE)'. Use admin|op)
  endif

else ifeq ($(NET),eth-mainnet)
  RPC_ALIAS := mainnet
  CHAIN_ID_FLAG := --chain-id 1
  # İleride aynı pattern ile MAINNET_ADMIN_ACCOUNT / MAINNET_OP_ACCOUNT eklersin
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
	@if [ "$(ROLE)" = "admin" ]; then \
		if [ -z "$(SEPOLIA_ADMIN_ACCOUNT)" ]; then echo "Missing SEPOLIA_ADMIN_ACCOUNT"; exit 1; fi; \
	elif [ "$(ROLE)" = "op" ]; then \
		if [ -z "$(SEPOLIA_OP_ACCOUNT)" ]; then echo "Missing SEPOLIA_OP_ACCOUNT"; exit 1; fi; \
	else \
		echo "Unknown ROLE '$(ROLE)'. Use admin|op"; exit 1; \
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
	@echo " Fragmented Art / ArtSenseV3 - Make Targets"
	@echo "=================================================="
	@echo ""
	@echo "NETWORK"
	@echo "  NET=anvil | NET=eth-sepolia | NET=eth-mainnet"
	@echo "  VERIFY=true | VERIFY=false"
	@echo ""
	@echo "ROLE (Signer Selection)"
	@echo "  ROLE=admin | ROLE=op"
	@echo "    - admin : DEFAULT_ADMIN_ROLE (multisig / admin EOA)"
	@echo "    - op    : OPERATOR_ROLE (all operators share identical permissions)"
	@echo ""
	@echo "  Examples:"
	@echo "    make deploy NET=anvil ROLE=admin"
	@echo "    make admin  NET=eth-sepolia ROLE=admin ACTION=sale ENABLE=true"
	@echo "    make web2purchase NET=eth-sepolia ROLE=op TO=0x.. QTY=3"
	@echo ""
	@echo "MAINNET SAFETY"
	@echo "  Any broadcast action on eth-mainnet requires explicit confirmation:"
	@echo "    CONFIRM_MAINNET=true"
	@echo ""
	@echo "  Example:"
	@echo "    make deploy NET=eth-mainnet ROLE=admin CONFIRM_MAINNET=true VERIFY=true"
	@echo ""
	@echo "DEPLOY & VERIFY"
	@echo "  Deploy supports optional Etherscan verification."
	@echo "  Verification is ONLY performed during deployment."
	@echo ""
	@echo "  Examples:"
	@echo "    make deploy NET=eth-sepolia ROLE=admin"
	@echo "    make deploy NET=eth-sepolia ROLE=admin VERIFY=true"
	@echo ""
	@echo "CORE"
	@echo "  make anvil                                   Start anvil at :8545"
	@echo "  make deploy [NET=...] [ROLE=admin]           Deploy to selected network"
	@echo ""
	@echo "ADMIN (ALL SETTERS IN ONE TARGET)"
	@echo "  make admin NET=... ROLE=admin ACTION=sale ENABLE=true|false"
	@echo "  make admin NET=... ROLE=admin ACTION=maxperwallet LIMIT=n"
	@echo "  make admin NET=... ROLE=admin ACTION=exclude WHO=0x.. EXCLUDED=true|false"
	@echo "  make admin NET=... ROLE=admin ACTION=paymenttoken TOKEN=0x.."
	@echo "  make admin NET=... ROLE=admin ACTION=saleqty Q1=n Q2=n"
	@echo "  make admin NET=... ROLE=admin ACTION=saleprices P1=3.5 P2=5            (USDC auto converts)"
	@echo "  make admin NET=... ROLE=admin ACTION=refundparams BPS=250"
	@echo "  make admin NET=... ROLE=admin ACTION=duedate DUE=timestamp"
	@echo "  make admin NET=... ROLE=admin ACTION=auctionproceeds PROCEEDS=3.5      (USDC auto converts)"
	@echo "  make admin NET=... ROLE=admin ACTION=contracturi CONTRACT_URI='ipfs://...'"
	@echo "  make admin NET=... ROLE=admin ACTION=tokenuris BASE_URI='ipfs://base/' FINAL_URI='ipfs://final/'"
	@echo "  make admin NET=... ROLE=admin ACTION=pause PAUSED=true|false"
	@echo ""
	@echo "ACTIONS / INTERACTIONS"
	@echo "  make web2purchase NET=... ROLE=op TO=0x.. QTY=n"
	@echo "  make refundweb2  NET=... ROLE=op TOKEN_ID=n"
	@echo "  make payproceeds NET=... ROLE=admin TOKEN_ID=n ONCHAIN=true|false"
	@echo "  make ownermint   NET=... ROLE=admin TO=0x.. QTY=n"
	@echo "  make deposit     NET=... ROLE=admin AMOUNT=10.25"
	@echo "  make withdraw    NET=... ROLE=admin TO=0x.. AMOUNT=5.75"
	@echo ""
	@echo "BATCH (JSON list)"
	@echo "  BATCH_JSON=script/data/purchaseweb2_batch.json make web2purchase-batch NET=... ROLE=op"
	@echo "  BATCH_JSON=script/data/payproceeds_batch.json   make payproceeds-batch NET=... ROLE=admin"
	@echo ""
	@echo "FACTORY"
	@echo "  make create-artsense NET=... ROLE=admin   Deploy new ArtSenseV3 via Factory"
	@echo ""
	@echo "DEPLOYMENT DATA"
	@echo "  make update-latest-deployment   Regenerate LatestDeployment.json"
	@echo "  (Runs automatically after deploy and deploy-usdc-mock.)"
	@echo ""
	@echo "STATUS / SNAPSHOT (read-only, no broadcast)"
	@echo "  make status NET=..."
	@echo "    Optional:"
	@echo "      NFT=0x..        Override contract address"
	@echo "      WHO=0x..        Print tokensOfOwner(WHO)"
	@echo "      TOKEN_ID=n      Print getTokenDetails + tokenURI"
	@echo "      DUMP_OWNERS=true|false"
	@echo ""
	@echo "E2E (ANVIL ONLY)"
	@echo "  make happy1-anvil"
	@echo "  make anvil-fastforward [FF_SECS=n] [FF_BLOCKS=n]"
	@echo "  make happy2-anvil"
	@echo "  make happy-anvil"
	@echo ""
	@echo "DEV"
	@echo "  make build"
	@echo "  make test"
	@echo "  make test-unit"
	@echo "  make test-invariant"
	@echo "  make fmt"
	@echo "  make clean-broadcast"
	@echo ""



# -----------------------------------------------------------------------------
# Core
# -----------------------------------------------------------------------------
anvil:
	anvil -p 8545

deploy: require-auth require-verify-key require-mainnet-confirm
	$(call FORGE_DEPLOY_SCRIPT,$(DEPLOY_SCRIPT_V3))
	@$(MAKE) update-latest-deployment



clean-broadcast:
	rm -rf broadcast

# -----------------------------------------------------------------------------
# Admin - Single target with ACTION + auto decimal conversions when needed
# Requires script/interactions/Admin.s.sol:Admin
# -----------------------------------------------------------------------------
admin: require-auth require-mainnet-confirm
	$(call REQUIRE,ACTION,Example: make admin NET=$(NET) ROLE=op/admin ACTION=sale ENABLE=true)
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
				exclude-add) \
			: "$${WHO:?Missing WHO}"; \
			export WHO="$(WHO)"; \
			;; \
		exclude-remove) \
			: "$${WHO:?Missing WHO}"; \
			export WHO="$(WHO)"; \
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
			echo "Valid ACTIONs: sale, maxperwallet, exclude-add, exclude-remove, paymenttoken, saleqty, saleprices, refundparams, duedate, auctionproceeds, contracturi, tokenuris, pause"; \
			exit 1; \
			;; \
	esac; \
	forge script script/interactions/Admin.s.sol:Admin \
		--rpc-url $(RPC_ALIAS) $(CHAIN_ID_FLAG) \
		--broadcast $(FORGE_AUTH) \
		$(VERBOSITY)




# -----------------------------------------------------------------------------
# Actions / Interactions (network-agnostic)
# -----------------------------------------------------------------------------

# purchaseForWeb2User(TO, QTY)
web2purchase: require-auth require-mainnet-confirm
	$(call REQUIRE,TO,Example: make web2purchase NET=$(NET) ROLE=op TO=0xabc... QTY=3)
	$(call REQUIRE,QTY,Example: make web2purchase NET=$(NET) ROLE=op TO=0xabc... QTY=3)
	TO=$(TO) QTY=$(QTY) \
	$(call FORGE_SCRIPT,script/interactions/PurchaseWeb2.s.sol:PurchaseWeb2)



# refundForWeb2User(TOKEN_ID)
refundweb2: require-auth require-mainnet-confirm
	$(call REQUIRE,TOKEN_ID,Example: make refundweb2 NET=$(NET) ROLE=op TOKEN_ID=7)
	TOKEN_ID=$(TOKEN_ID) \
	$(call FORGE_SCRIPT,script/interactions/RefundWeb2.s.sol:RefundWeb2)



# payProceeds(TOKEN_ID, ONCHAIN)
payproceeds: require-auth require-mainnet-confirm
	$(call REQUIRE,TOKEN_ID,Example: make payproceeds NET=$(NET) ROLE=op TOKEN_ID=0 ONCHAIN=true)
	$(call REQUIRE,ONCHAIN,Example: make payproceeds NET=$(NET) ROLE=op TOKEN_ID=0 ONCHAIN=true)
	TOKEN_ID=$(TOKEN_ID) ONCHAIN=$(ONCHAIN) \
	$(call FORGE_SCRIPT,script/interactions/PayProceeds.s.sol:PayProceeds)



# -----------------------------------------------------------------------------
# Batch (JSON-driven)
# -----------------------------------------------------------------------------
# BATCH_JSON=script/data/purchaseweb2_batch.json make web2purchase-batch NET=anvil
BATCH_JSON ?= script/data/purchaseweb2_batch.json

web2purchase-batch: require-auth require-mainnet-confirm
	$(call REQUIRE,BATCH_JSON,Example: BATCH_JSON=script/data/purchaseweb2_batch.json make web2purchase-batch NET=anvil ROLE=op)
	BATCH_JSON=$(BATCH_JSON) $(call FORGE_SCRIPT,script/Interactions/PurchaseWeb2Batch.s.sol:PurchaseWeb2Batch)



# BATCH_JSON=script/data/payproceeds_batch.json make payproceeds-batch NET=anvil
payproceeds-batch: require-auth require-mainnet-confirm
	$(call REQUIRE,BATCH_JSON,Example: BATCH_JSON=script/data/payproceeds_batch.json make payproceeds-batch NET=anvil ROLE=op)
	BATCH_JSON=$(BATCH_JSON) $(call FORGE_SCRIPT,script/Interactions/PayProceedsBatch.s.sol:PayProceedsBatch)



# -----------------------------------------------------------------------------
# LatestDeployment.json (post-deploy)
# -----------------------------------------------------------------------------
update-latest-deployment:
	node scripts/update-latest-deployment.js

# ownerMint(TO, QTY)
ownermint: require-auth require-mainnet-confirm
	$(call REQUIRE,TO,Example: make ownermint NET=$(NET) ROLE=op TO=0xabc... QTY=2)
	$(call REQUIRE,QTY,Example: make ownermint NET=$(NET) ROLE=op TO=0xabc... QTY=2)
	TO=$(TO) QTY=$(QTY) \
	$(call FORGE_SCRIPT,script/interactions/OwnerMint.s.sol:OwnerMint)



# deposit(AMOUNT in USDC)  (script includes approve logic)
deposit: require-auth require-mainnet-confirm
	$(call REQUIRE,AMOUNT,Example: make deposit NET=$(NET) ROLE=admin AMOUNT=10.25)
	AMOUNT=$(call TO_USDC,$(AMOUNT)) \
	$(call FORGE_SCRIPT,script/interactions/Deposit.s.sol:Deposit)



# withdraw(TO, AMOUNT in USDC)
withdraw: require-auth require-mainnet-confirm
	$(call REQUIRE,TO,Example: make withdraw NET=$(NET) ROLE=admin TO=0xabc... AMOUNT=5.75)
	$(call REQUIRE,AMOUNT,Example: make withdraw NET=$(NET) ROLE=admin TO=0xabc... AMOUNT=5.75)
	TO=$(TO) AMOUNT=$(call TO_USDC,$(AMOUNT)) \
	$(call FORGE_SCRIPT,script/interactions/Withdraw.s.sol:Withdraw)



# -----------------------------------------------------------------------------
# Status / Snapshot (read-only; no broadcast/auth)
# -----------------------------------------------------------------------------
# NOTE: you can pass optional env vars if Status.s.sol reads them via vm.envOr(...)
# e.g.:
#   make status NET=anvil
#   make status NET=eth-sepolia WHO=0x...            (tokensOfOwner)
#   make status NET=eth-sepolia TOKEN_ID=12          (getTokenDetails + tokenURI)
#   make status NET=eth-sepolia DUMP_OWNERS=true     (getAllOwners)
#   make status NET=eth-sepolia NFT=0x...            (override target contract)
status:
	NFT=$(NFT) WHO=$(WHO) TOKEN_ID=$(TOKEN_ID) DUMP_OWNERS=$(DUMP_OWNERS) \
	forge script script/interactions/Status.s.sol:Status \
		--rpc-url $(RPC_ALIAS) $(CHAIN_ID_FLAG) -vv



# factory.createArtSense()
create-artsense: require-auth require-mainnet-confirm
	$(call FORGE_SCRIPT,script/interactions/CreateArtSense.s.sol:CreateArtSense)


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

DEPLOY_FACTORY ?= script/DeployArtSenseFactory.s.sol:DeployArtSenseFactory

deploy-factory: require-auth require-verify-key
	$(call FORGE_DEPLOY_SCRIPT,$(DEPLOY_FACTORY))
	@$(MAKE) update-latest-deployment


build:
	forge build

test:
	forge test -vvv

test-unit:
	forge test --match-path "test/unit/ArtSenseV3/*.t.sol"

test-invariant:
	forge test --match-path "test/invariant/ArtSenseV3/Invariant.t.sol" -vvv

fmt:
	forge fmt
