# MotoClub Connect - Ionic

MotoClub Connect is a mobile application built using Ionic Angular, with Express.js and Node.js as the backend. The app is designed to help motorcycle clubs manage their members, organize rides and events, and facilitate social interaction among members—much like a social media platform specifically for motorcycle enthusiasts.

## Table of Contents
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Screenshots](#screenshots)
- [Installation](#installation)
- [Running the App](#running-the-app)
- [API Endpoints](#api-endpoints)
- [Versioning](#versioning)
- [Contributing](#contributing)
- [License](#license)

## Features
- **User Registration**: Register as a new user, join motorcycle clubs, or create your own.
- **Event Management**: Create and manage rides, events, and meetings for your club.
- **Member Management**: Register members, assign roles, and manage permissions within your club.
- **Social Features**: Post ride updates, share experiences, and interact with fellow club members.
- **Mobile-first**: Optimized for mobile using Ionic, but also responsive across devices.

## Tech Stack
- **Frontend**: Ionic Angular
- **Backend**: Node.js with Express.js
- **Database**: MongoDB (with Mongoose)
- **API Integration**: RESTful API architecture


### Prerequisites
Make sure you have the following installed:
- [Node.js](https://nodejs.org/) (v22.3.0 or later recommended)
- [Ionic CLI](https://ionicframework.com/docs/cli) (v7 or later)
- [MongoDB](https://www.mongodb.com/try/download/community) (local or cloud instance like MongoDB Atlas)
- Android/iOS emulator (optional, for testing on mobile devices)

### Clone the repository
```bash
git clone https://github.com/rgglenn150/motoclub-connect-ionic.git
cd motoclub-connect
```

## Versioning

The app's version lives in one place: `version` in `package.json`. The Me page shows it as `motoclubconnect vX.Y.Z`; nothing else holds a copy.

Every pull request that changes the shipped app bumps the version **in the same PR**:

| Change | Bump | Example |
|--------|------|---------|
| Bug fix | patch | 1.0.0 → 1.0.1 |
| New feature (or a fix and a feature together) | minor, patch back to 0 | 1.0.1 → 1.1.0 |

- **No bump** for changes that don't alter the shipped app (tests only, docs, specs, CI) and for release merges (`development` → `master`).
- **Two open PRs bumped to the same number?** Whichever merges second bumps again above the first before it merges, so every merge to `development` ends on a new, higher version. Git shows this as a conflict on the `version` line.
