import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import { getFirestore, doc, getDocFromServer, runTransaction } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

// Do not enable Firestore persistence: no account's ledger is cached on disk.
export function createCloud(config) {
  const app=initializeApp(config), auth=getAuth(app), db=getFirestore(app);
  const ref=uid=>doc(db,'users',uid,'ledger','current');
  return {
    watch(callback) { return onAuthStateChanged(auth,callback); },
    signIn() { const provider=new GoogleAuthProvider(); provider.setCustomParameters({prompt:'select_account'}); return signInWithPopup(auth,provider); },
    signOut() { return signOut(auth); },
    async load(uid) {
      if(auth.currentUser?.uid!==uid) throw new Error('authentication-changed');
      const snapshot=await getDocFromServer(ref(uid));
      if(!snapshot.exists()) return {revision:0,data:null};
      const value=snapshot.data();
      if(!Number.isSafeInteger(value.revision)||value.revision<1||typeof value.data!=='string') throw new Error('invalid-cloud-data');
      return {revision:value.revision,data:JSON.parse(value.data)};
    },
    async save(uid,expected,data) {
      if(auth.currentUser?.uid!==uid) throw new Error('authentication-changed');
      return runTransaction(db,async tx=>{
        if(auth.currentUser?.uid!==uid) throw new Error('authentication-changed');
        const snapshot=await tx.get(ref(uid));
        const current=snapshot.exists()?snapshot.data().revision:0;
        if(!Number.isSafeInteger(current)||current!==expected) throw new Error('ledger-conflict');
        const revision=current+1;
        tx.set(ref(uid),{revision,data:JSON.stringify(data)});
        return revision;
      });
    }
  };
}
