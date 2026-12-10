# CineVault — Film Hall Booking System

A modular Film Hall Booking System built with **TypeScript**, **HTML5**, **Custom CSS**, and **Tailwind CSS**.

## Folder Structure

```text
cinevault-booking-system/
├── index.html      # Base HTML structure & Tailwind CSS setup
├── styles.css      # Custom cinema screen perspective, seat styling & animations
├── app.ts          # Strongly-typed TypeScript application logic
├── tsconfig.json   # TypeScript compiler configuration
├── package.json    # Project scripts & TypeScript devDependency
└── README.md       # Setup & run instructions
```

## How to Run Locally

1. Install dependencies:
   ```bash
   npm install
   ```
2. Compile `app.ts` into `dist/app.js`:
   ```bash
   npm run build
   ```
3. Serve the folder with any local static server (e.g., VS Code **Live Server**, `npx serve .`, or `python3 -m http.server 8080`) and open `http://localhost:8080` in your browser.
