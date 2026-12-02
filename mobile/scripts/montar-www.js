// Copia o site (index.html + js/) para mobile/www e troca as bibliotecas da CDN por cópias locais.
const fs=require('fs'),path=require('path');
const raiz=path.resolve(__dirname,'..','..'),www=path.resolve(__dirname,'..','www');
fs.rmSync(www,{recursive:true,force:true});fs.mkdirSync(path.join(www,'js','vendor'),{recursive:true});
for(const f of fs.readdirSync(path.join(raiz,'js')))if(f.endsWith('.js'))fs.copyFileSync(path.join(raiz,'js',f),path.join(www,'js',f));
const nm=path.resolve(__dirname,'..','node_modules');
fs.copyFileSync(path.join(nm,'@supabase/supabase-js/dist/umd/supabase.js'),path.join(www,'js/vendor/supabase.js'));
fs.copyFileSync(path.join(nm,'xlsx/dist/xlsx.full.min.js'),path.join(www,'js/vendor/xlsx.full.min.js'));
let h=fs.readFileSync(path.join(raiz,'index.html'),'utf8');
const antes=h;
h=h.replace(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase[^"]*"><\/script>/,'<script src="js/vendor/supabase.js"></script>')
   .replace(/<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/xlsx[^"]*"( defer)?><\/script>/,'<script src="js/vendor/xlsx.full.min.js" defer></script>');
if(h===antes||/cdn\.jsdelivr/.test(h))throw new Error('Não achei as bibliotecas da CDN no index.html');
fs.writeFileSync(path.join(www,'index.html'),h);
console.log('www montado em',www);
