#!/bin/bash
# Pre-build check script - Run before Docker build to catch errors early
# Checks all packages and apps in the correct build order

set -e

echo "🔍 Running comprehensive pre-build checks..."
echo "=========================================="
echo ""

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

ERRORS=0
TOTAL_CHECKS=0

# Function to run a check
run_check() {
    local name=$1
    local command=$2
    TOTAL_CHECKS=$((TOTAL_CHECKS + 1))
    
    echo -e "${BLUE}[$TOTAL_CHECKS]${NC} $name..."
    if eval "$command" > /dev/null 2>&1; then
        echo -e "    ${GREEN}✓${NC} Passed"
        return 0
    else
        echo -e "    ${RED}✗${NC} Failed"
        ERRORS=$((ERRORS + 1))
        return 1
    fi
}

# Function to run a check with detailed output on failure
run_check_detailed() {
    local name=$1
    local command=$2
    local detail_command=$3
    TOTAL_CHECKS=$((TOTAL_CHECKS + 1))
    
    echo -e "${BLUE}[$TOTAL_CHECKS]${NC} $name..."
    if eval "$command" > /dev/null 2>&1; then
        echo -e "    ${GREEN}✓${NC} Passed"
        return 0
    else
        echo -e "    ${RED}✗${NC} Failed"
        echo -e "    ${YELLOW}Details:${NC}"
        eval "$detail_command" | head -20 | sed 's/^/      /'
        ERRORS=$((ERRORS + 1))
        return 1
    fi
}

echo "📦 Phase 1: Building shared packages"
echo "--------------------------------------"

# Check 1: Build packages/db
run_check_detailed \
    "Building @fragmented-art/db" \
    "npm run build --workspace=@fragmented-art/db" \
    "npm run build --workspace=@fragmented-art/db 2>&1"

# Check 2: Build packages/contracts
run_check_detailed \
    "Building @fragmented-art/contracts" \
    "npm run build --workspace=@fragmented-art/contracts" \
    "npm run build --workspace=@fragmented-art/contracts 2>&1"

# Check 3: Build packages/event-grouping
run_check_detailed \
    "Building @fragmented-art/event-grouping" \
    "npm run build --workspace=@fragmented-art/event-grouping" \
    "npm run build --workspace=@fragmented-art/event-grouping 2>&1"

echo ""
echo "🔍 Phase 2: Type checking applications"
echo "--------------------------------------"

# Check 4: TypeScript type checking for worker
run_check_detailed \
    "Type checking @fragmented-art/worker" \
    "npx tsc --noEmit --project apps/worker/tsconfig.json" \
    "npx tsc --noEmit --project apps/worker/tsconfig.json 2>&1"

# Check 5: TypeScript type checking for dashboard
run_check_detailed \
    "Type checking @fragmented-art/dashboard" \
    "npx tsc --noEmit --project apps/dashboard/tsconfig.json" \
    "npx tsc --noEmit --project apps/dashboard/tsconfig.json 2>&1"

echo ""
echo "🏗️  Phase 3: Building applications"
echo "--------------------------------------"

# Check 6: Build worker
run_check_detailed \
    "Building @fragmented-art/worker" \
    "npm run build --workspace=@fragmented-art/worker" \
    "npm run build --workspace=@fragmented-art/worker 2>&1"

# Check 7: Build dashboard (Next.js)
run_check_detailed \
    "Building @fragmented-art/dashboard (Next.js)" \
    "npm run build --workspace=@fragmented-art/dashboard" \
    "npm run build --workspace=@fragmented-art/dashboard 2>&1"

echo ""
echo "=========================================="
if [ $ERRORS -eq 0 ]; then
    echo -e "${GREEN}✅ All $TOTAL_CHECKS checks passed!${NC}"
    echo -e "${GREEN}✅ Safe to run Docker build.${NC}"
    echo ""
    echo "Next steps:"
    echo "  cd infra"
    echo "  docker-compose build --no-cache"
    exit 0
else
    echo -e "${RED}❌ Found $ERRORS error(s) out of $TOTAL_CHECKS checks.${NC}"
    echo -e "${RED}❌ Please fix errors before running Docker build.${NC}"
    exit 1
fi
