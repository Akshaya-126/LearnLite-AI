# LearnLite AI
### Smart Learning, Seamlessly Powered by On-Device and Cloud AI

LearnLite AI is an AI-powered learning platform designed to make education more interactive, accessible, and reliable. It combines on-device AI and cloud AI to provide intelligent learning assistance, automated quiz generation, and learning progress tracking.

With an offline-first approach, LearnLite AI aims to reduce dependency on continuous internet connectivity by maintaining learning data locally and synchronizing it with the cloud when connectivity becomes available.

---

## Overview

Students often need instant explanations, practice questions, and a convenient way to track their learning progress. However, traditional learning platforms may depend heavily on internet connectivity and provide limited flexibility.

**LearnLite AI addresses this challenge** by combining AI-powered learning assistance with hybrid AI processing and offline-first data management.

The application provides a unified learning environment where students can ask questions, generate quizzes, review previous learning activities, and monitor their progress.

## Features

### 1. AI Learning Assistant
- Ask academic questions and receive AI-generated explanations.
- Get assistance with understanding different concepts.
- Uses hybrid AI processing to support suitable local queries and more complex cloud-based queries.

### 2. AI-Powered Quick Quiz
- Automatically generates multiple-choice questions.
- Provides four answer options for each question.
- Identifies the correct answer.
- Includes explanations to reinforce learning.
- Helps students evaluate their understanding.

### 3. Learning History
- Maintains records of previous learning activities.
- Stores quiz attempts and learning sessions.
- Allows students to revisit their learning activities.

### 4. Hybrid AI Processing
- Uses on-device AI for suitable queries.
- Escalates more complex queries to cloud AI.
- Aims to balance responsiveness, availability, and AI capabilities.

### 5. Offline-First Data Management
- Uses IndexedDB for local data persistence.
- Stores learning records, sessions, and quiz attempts on the device.
- Supports synchronization with Firebase when connectivity is restored.

### 6. Student Dashboard
- Centralized learning interface.
- Quick access to the AI assistant and quizzes.
- Learning activity and progress overview.

---

## System Architecture

LearnLite AI follows a hybrid, offline-first architecture.

```text
                STUDENT
                   |
                   v
             LEARNLITE AI
                   |
          +--------+--------+
          |                 |
          v                 v
    AI LEARNING         QUICK QUIZ
    ASSISTANT           GENERATION
          |
          v
     HYBRID AI ROUTER
          |
     +----+----+
     |         |
     v         v
 ON-DEVICE   CLOUD AI
    AI       PROCESSING
     |         |
     +----+----+
          |
          v
     AI RESPONSE
          |
          v
     STUDENT UI

          |
          v
    LOCAL STORAGE
      IndexedDB
          |
          v
    FIREBASE SYNC
          |
          v
     CLOUD STORAGE
```

### Data Flow

1. The student interacts with the application.
2. Learning queries are processed through the hybrid AI workflow.
3. Suitable queries are handled using on-device AI, while more complex queries can be escalated to cloud AI.
4. Learning records and quiz attempts are stored locally using IndexedDB.
5. When connectivity is available, local records can be synchronized with Firebase.

---

## Technology Stack

| Category | Technologies |
|---|---|
| Frontend | React |
| Programming Language | TypeScript, JavaScript |
| Styling | HTML, CSS |
| AI Integration | Firebase AI Logic, Gemini |
| Local Database | IndexedDB |
| Cloud Backend | Firebase |
| Development Tools | Visual Studio Code, Git, GitHub |

---

## Project Structure

The project is organized around frontend components, Firebase integration, and local data management.

```text
LearnLite-AI/
│
├── public/
│
├── src/
│   ├── components/
│   ├── pages/
│   ├── firebase/
│   ├── services/
│   ├── database/
│   ├── utils/
│   ├── App.tsx
│   └── main.tsx
│
├── .gitignore
├── index.html
├── package.json
├── package-lock.json
├── tsconfig.json
└── vite.config.ts
```

*Note: Adjust the folder structure above to match your actual repository.*

---

## Getting Started

Follow these instructions to run LearnLite AI locally.

### Prerequisites

Make sure you have installed:

- Node.js
- npm
- Git
- Visual Studio Code (recommended)

### 1. Clone the repository

```bash
git clone https://github.com/Akshaya-126/LearnLite-AI.git
```

### 2. Navigate to the project directory

```bash
cd LearnLite-AI
```

### 3. Install dependencies

```bash
npm install
```

### 4. Configure Firebase

Create a Firebase project in the [Firebase Console](https://console.firebase.google.com/).

Configure the Firebase services required by the application, including authentication, Firestore, and AI integration as applicable.

Add your Firebase configuration using the environment variables expected by your application.

**Important:** Never commit private credentials, service-account keys, or secret API keys to GitHub.

### 5. Start the development server

```bash
npm run dev
```

Open the local URL displayed in your terminal to access LearnLite AI.

---

## Offline-First Approach

One of the main goals of LearnLite AI is to provide a more reliable learning experience even when network connectivity is limited.

The application uses IndexedDB to maintain local learning data. Firebase provides cloud-side storage and synchronization capabilities.

This architecture helps maintain learning activity locally and supports synchronization when the device reconnects to the internet.

---

## Challenges & Learnings

Developing LearnLite AI independently provided practical experience in building a complete AI-powered application.

Some of the key challenges included:

- Integrating on-device and cloud AI into a single workflow.
- Designing an offline-first data management approach.
- Managing local-to-cloud data synchronization.
- Handling inconsistent AI-generated JSON responses.
- Managing React component state and rendering behavior.
- Connecting frontend components, AI services, and Firebase.

Working through these challenges improved my understanding of AI integration, frontend development, database management, and application architecture.

---

## Future Enhancements

- Smarter routing between on-device and cloud AI.
- Improved offline synchronization and conflict resolution.
- Personalized learning recommendations.
- Subject-specific and difficulty-based quiz generation.
- Advanced learning analytics and performance insights.
- Multilingual learning assistance.
- Adaptive learning paths based on student performance.

---

## Developer

**Akshaya P.**

B.E. Computer Science and Engineering

GitHub: [@Akshaya-126](https://github.com/Akshaya-126)

---

## Acknowledgements

- [Firebase](https://firebase.google.com/) for backend services and AI integration.
- [Google Gemini](https://ai.google.dev/) for generative AI capabilities.
- The open-source developer community for useful tools and resources.

---

**LearnLite AI – Making learning smarter, more accessible, and more reliable through hybrid AI.**
