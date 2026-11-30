
const { initializeApp, cert } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");

const serviceAccount = require("./serviceAccountKey.json");

initializeApp({
  credential: cert(serviceAccount),
});

// Replace with your actual admin account UID
const uid = "NnPi7vd7KGOq1J8HyeB3qu9HAgf1";

async function setAdmin() {
  try {
    const user = await getAuth().getUser(uid);

    await getAuth().setCustomUserClaims(uid, {
      admin: true,
    });

    console.log("Admin privileges assigned successfully!");
    console.log("Email:", user.email);
    console.log("UID:", user.uid);
  } catch (error) {
    console.error("Error assigning admin role:", error);
  }
}

setAdmin();
