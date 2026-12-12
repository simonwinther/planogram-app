FROM node:20-alpine

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install

COPY . .
RUN npm run build

EXPOSE 6769

# Data directory for SQLite + images
VOLUME /app/data

CMD ["npm", "start", "--", "-p", "6769"]
