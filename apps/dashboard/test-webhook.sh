#!/bin/bash
echo "Testing webhook endpoint..."
curl -X GET http://localhost:3000/api/webhook
echo ""
echo ""
echo "Checking events..."
curl http://localhost:3000/api/events | jq '.total, .events[0:3]'
