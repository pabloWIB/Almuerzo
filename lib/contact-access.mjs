// Project administrators are reviewed with the server code. Extra operators
// can still be configured through CONTACT_ADMIN_EMAILS in the deployment.
const projectAdministrators=new Set(['pablonietoperez369@gmail.com']);

export function isContactAdministrator(user){
 const email=String(user?.email||'').trim().toLowerCase();
 if(!email)return false;
 const configured=String(process.env.CONTACT_ADMIN_EMAILS||'').split(',').map(value=>value.trim().toLowerCase()).filter(Boolean);
 return projectAdministrators.has(email)||configured.includes(email);
}
