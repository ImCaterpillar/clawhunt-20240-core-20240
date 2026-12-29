FROM node:20-alpine

WORKDIR /app
COPY . /app

# Run full offline verification: reference + alternative in clean git-apply copies,
# then run 12-mutant rejection suite.
CMD ["sh", "-c", "node verifier/docker_verify.js"]
