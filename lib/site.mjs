export const SITE_URL='https://almuerzo.wiblabs.com.co';
export const WIB={name:'WIB Labs',website:'https://wiblabs.com.co/',github:'https://github.com/pabloWIB',fiverr:'https://www.fiverr.com/pablonietop',linkedin:'https://www.linkedin.com/company/wiblabs',instagram:'https://www.instagram.com/wib.labs/'};
export const LEGAL={name:'Pablo Nieto Pérez',address:'Calle 48, Manizales, Caldas, Colombia',email:'team@wiblabs.com.co',phone:'+57 315 145 0725'};
export const LEGAL_VERSION='2026-12-09';
export function publicSite(){
 const email=String(process.env.CONTACT_PUBLIC_EMAIL||LEGAL.email).trim();
 const phone=String(process.env.CONTACT_WHATSAPP||'573151450725').replace(/\D/g,'');
 return {brand:WIB,contactEmail:/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)?email:LEGAL.email,whatsapp:/^\d{10,15}$/.test(phone)?'https://wa.me/'+phone:null,legal:{...LEGAL,version:LEGAL_VERSION},contactReady:process.env.CONTACT_ENABLED==='true'&&!!process.env.SUPABASE_URL&&!!process.env.SUPABASE_SERVICE_ROLE_KEY&&String(process.env.CONTACT_RATE_SECRET||'').length>=32};
}
