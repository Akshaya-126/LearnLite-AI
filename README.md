# 🚀 LearnLite AI

### Learn anywhere. Learn offline.

**LearnLite AI** is an AI-powered learning platform that combines on-device AI and cloud AI to make learning more accessible, interactive, and reliable.

Developed as part of the **#BuildHybridAI hackathon**, the project explores **Firebase AI Logic and Hybrid Inference**, bringing together Gemini Nano for on-device inference and Gemini Cloud for selected complex queries.

Students can ask academic questions, generate quizzes, review learning history, and monitor their learning progress through an offline-first experience.

---

## 💡 Overview

Traditional AI-powered applications often depend heavily on cloud-based inference. Every request sent to a cloud model requires internet connectivity and consumes cloud inference resources.

LearnLite AI explores a different approach:

**Why send every question to the cloud when suitable AI inference can happen directly on the device?**

By combining on-device and cloud AI, LearnLite AI aims to reduce unnecessary cloud inference requests while maintaining access to cloud AI when required.

The platform provides a unified learning environment with AI-assisted explanations, automated quiz generation, learning history, and progress tracking.

---

## ✨ Key Features

### 1. AI Learning Assistant

- Ask academic questions and receive AI-generated explanations.
- Get assistance with understanding different concepts.
- Uses hybrid AI processing to handle suitable queries locally and selected complex queries through cloud AI.
- Maintains learning records for future reference.

### 2. AI-Powered Quick Quiz

- Generate multiple-choice quizzes from learning topics.
- Generates five questions per quiz.
- Provides four answer options for each question.
- Identifies the correct answer and provides explanations.
- Allows students to attempt quizzes and evaluate their understanding.

### 3. Hybrid AI Processing

LearnLite AI integrates on-device and cloud AI through Firebase AI Logic.

- **On-device AI – Gemini Nano:** Handles suitable learning queries locally.
- **Cloud AI – Gemini:** Handles selected queries that benefit from cloud-based inference.
- **Inference Routing:** Uses predefined routing rules to select the appropriate inference environment.

This approach helps reduce unnecessary cloud requests, cloud token consumption, and dependence on continuous internet connectivity.

### 4. Question Stack

Students can add multiple questions and submit them together.

- Add questions individually using the Next option.
- Submit the collected questions for processing.
- Processes questions sequentially, one at a time.
- Each question is independently routed through the inference rules.
- Displays the generated responses as processing completes.

### 5. Quiz Stack

Students can add multiple learning topics and submit them together.

- Add multiple topics before submission.
- Generates quizzes sequentially, one topic at a time.
- Displays generation status for individual topics.
- Makes completed quizzes available in the Quick Quiz interface.
- Allows students to start and attempt generated quizzes.

**Why introduce Question and Quiz Stacks?**

On-device AI performance can vary depending on the hardware and processing resources available on a user's system, including GPU capabilities. Running multiple inference tasks simultaneously may create unnecessary competition for limited resources.

The stacks organize requests into sequential workflows, helping manage inference workloads and avoid unnecessary concurrent model requests. They also reduce the need for students to submit every question or topic manually.

### 6. Offline-First Data Management

- Uses IndexedDB for local data persistence.
- Stores supported learning records, sessions, and quiz attempts locally.
- Supports synchronization of learning data with Firebase Firestore when connectivity is available.
- Allows supported on-device learning features to work without continuous internet connectivity.

### 7. Student Dashboard

- Centralized learning interface.
- Quick access to the AI Learning Assistant and Quick Quiz.
- Separate Question Stack and Quiz Stack.
- Personal learning overview.
- Learning history and quiz performance.

---

## 🏗️ System Architecture

LearnLite AI follows a hybrid AI and offline-first architecture.

![LearnLite AI System Architecture](docs/architecture.png)

### Architecture Explanation

**1. Student Interaction**

Students interact with LearnLite AI through the Student Dashboard, AI Learning Assistant, Quick Quiz, and Learning History.

**2. Hybrid AI Routing**

Learning questions are processed through predefined inference-routing rules to determine whether they should use on-device or cloud AI.

**3. On-device AI – Gemini Nano**

Suitable learning queries are processed locally using Gemini Nano, reducing the need to send those requests to cloud inference.

**4. Cloud AI – Gemini**

Selected complex learning queries are processed using cloud-based Gemini.

**5. AI Response**

The generated response is returned to the student interface and can be saved as a learning record.

**6. Local Storage and Cloud Synchronization**

IndexedDB maintains supported learning data locally. Firebase Cloud Firestore synchronizes supported records when internet connectivity is available.

---

## 🔄 Application Workflows

### AI Learning Assistant Workflow

1. The student enters an academic question.
2. The application evaluates the question using predefined routing rules.
3. Suitable queries are processed using Gemini Nano.
4. Selected complex queries are routed to cloud Gemini.
5. The generated explanation is displayed to the student.
6. The learning record is saved locally and synchronized when connectivity is available.

### Question Stack Workflow

1. The student enters multiple questions.
2. Each question is added to the stack using the Next option.
3. The student submits the collected questions.
4. The application processes them sequentially.
5. Each question follows the hybrid inference-routing workflow.
6. The responses and processing statuses are displayed in the application.

### Quiz Stack Workflow

1. The student enters multiple learning topics.
2. Each topic is added using the Next option.
3. The student submits the collected topics.
4. Topics are processed sequentially using on-device Gemini Nano.
5. Five-question quizzes are generated for each topic.
6. Completed quizzes appear in the Quick Quiz interface.
7. The student selects Start Quiz to attempt a generated quiz.

### Cloud Synchronization Workflow

1. Supported learning records, sessions, and quiz attempts are saved in IndexedDB.
2. The application checks for pending data synchronization.
3. When connectivity is available, supported records are synchronized with Firebase Firestore.
4. The application can retain local learning data while offline.

> **Storage note:** The Question Stack is stored locally in IndexedDB. Generated quiz cards are currently maintained in application state and are not persisted across a page reload. These are separate from the learning records and quiz attempts synchronized with Firestore.

---

## 🛠️ Technology Stack

| Category | Technologies |
|---|---|
| Frontend | React.js |
| Programming Language | TypeScript, JavaScript |
| Styling | HTML, CSS |
| AI Integration | Firebase AI Logic |
| On-device AI | Gemini Nano |
| Cloud AI | Gemini |
| Authentication | Firebase Authentication |
| Cloud Database | Firebase Cloud Firestore |
| Local Database | IndexedDB |
| Build Tool | Vite |
| Development Tools | Visual Studio Code, Git, GitHub |

---

## 📂 Project Structure

The project is organized around frontend components, Firebase integration, AI services, and local data management.

```text
LearnLite-AI/
│
├── public/
│
├── docs/
│   └── architecture.png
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

*Note: The structure above is illustrative. Adjust it to match the actual folders and files in the repository.*

---

## 🚀 Getting Started

Follow these instructions to run LearnLite AI locally.

### Prerequisites

Make sure you have installed:

- Node.js
- npm
- Git
- Visual Studio Code (recommended)
- A supported browser and device environment for on-device Gemini Nano inference

### 1. Clone the Repository

```bash
git clone https://github.com/Akshaya-126/LearnLite-AI.git
```

### 2. Navigate to the Project Directory

```bash
cd LearnLite-AI
```

### 3. Install Dependencies

```bash
npm install
```

### 4. Configure Firebase

1. Create a Firebase project in the [Firebase Console](https://console.firebase.google.com/).
2. Configure Firebase Authentication.
3. Set up Cloud Firestore.
4. Configure Firebase AI Logic and the required AI models.
5. Add the Firebase configuration using the environment variable names expected by the application.
6. Configure App Check if it is enabled in your project.

**Important:** Never commit private credentials, service-account files, or secret keys to GitHub.

### 5. Start the Development Server

```bash
npm run dev
```

Open the local URL displayed in your terminal to access LearnLite AI.

---

## 🌐 Offline-First Approach

LearnLite AI is designed to reduce dependence on continuous internet connectivity.

| Component | Purpose |
|---|---|
| Gemini Nano | Suitable AI inference directly on the device |
| Gemini Cloud | Selected cloud-based AI requests |
| IndexedDB | Local storage of supported learning data |
| Firebase Firestore | Cloud synchronization of supported records |

The application maintains supported learning data locally and synchronizes it with Firestore when connectivity becomes available.

**Note:** On-device AI availability depends on browser and device compatibility and access to the local model. Cloud inference requires an internet connection.

---

## 🧠 Challenges & Learnings

Developing LearnLite AI involved solving practical challenges in building a hybrid AI application.

Some of the key challenges included:

- Integrating on-device and cloud AI into a single application.
- Implementing inference-routing rules.
- Managing local data persistence and cloud synchronization.
- Handling and validating AI-generated JSON responses.
- Managing sequential AI task processing.
- Handling hardware-dependent on-device inference performance.
- Managing React component state and rendering behavior.
- Connecting frontend components, AI services, and Firebase.

Working through these challenges provided practical experience in hybrid AI architecture, offline-first application development, and AI-powered educational workflows.

---

## 🔮 Future Enhancements

- Smarter routing between on-device and cloud AI.
- Persistent storage for generated quiz queues.
- Improved offline synchronization and conflict resolution.
- Personalized learning recommendations.
- Subject-specific and difficulty-based quiz generation.
- Advanced learning analytics and performance insights.
- Multilingual learning assistance.
- Adaptive learning paths based on student performance.

---

## 👩‍💻 Developer

**Akshaya P.**

B.E. Computer Science and Engineering

GitHub: [@Akshaya-126](https://github.com/Akshaya-126)

---

## 🙌 Acknowledgements

- [Firebase](https://firebase.google.com/) for Firebase services and AI integration.
- [Google Gemini](https://ai.google.dev/) for generative AI capabilities.
- The open-source developer community for useful tools and resources.

---

**LearnLite AI – Learn anywhere. Learn offline.**

Developed as part of **#BuildHybridAI**.

#BuildHybridAI #FirebaseAI #FirebaseAILogic #GeminiNano #HybridAI #OnDeviceAI #GenerativeAI #EdTech