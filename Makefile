SHELL := /bin/bash

-include .env

# ---- Config ----
ANVIL_RPC ?= http://127.0.0.1:8545
ANVIL_PRIVATE_KEY ?= 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
ANVIL_SENDER ?= 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266

DEPLOY_SCRIPT_V2_5 ?= script/DeployArtSenseV2Optimized.s.sol:DeployArtSenseV2Optimized
VERBOSITY ?= -vvvv

# ---- Targets ----
.PHONY: help anvil deploy-anvil-v2_5 clean-broadcast test fmt build

help:
	@echo "Targets:"
	@echo "  make anvil                Start anvil on :8545"
	@echo "  make deploy-anvil-v2_5    Deploy to anvil (broadcast)"
	@echo "  make clean-broadcast      Remove broadcast/ artifacts"
	@echo "  make build                Build contracts"
	@echo "  make test                 Run tests"
	@echo "  make test-unit            Runs v2_5 unit tests"
	@echo "  make fmt                  Format"

anvil:
	anvil -p 8545

deploy-anvil-v2_5:
	forge script $(DEPLOY_SCRIPT_V2_5) \
	  --rpc-url $(ANVIL_RPC) \
	  --broadcast \
	  --private-key $(ANVIL_PRIVATE_KEY) \
	  $(VERBOSITY)



clean-broadcast:
	rm -rf broadcast

build:
	forge build

test:
	forge test -vvv

test-unit:
	forge test --match-path "test/unit/ArtSenseV2Optimized/*.t.sol"

fmt:
	forge fmt
