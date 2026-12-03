pkill -f "node server.js" 2>/dev/null; sleep 0.5
bash /tmp/pgt/reset.sh 2>&1 | grep -v -i "already\|notice"
psql -h /tmp/pgt -p 5499 -U postgres -d t -q -v ON_ERROR_STOP=1 -f /tmp/uitest/seed.sql >/dev/null && echo seeded
cd /tmp/uitest && (node server.js > server.log 2>&1 &) && sleep 1
timeout 600 node ui.test.js
node /tmp/uitest/app.test.js
# recebimento pela nota: base limpa
pkill -f "node server.js" 2>/dev/null; sleep 0.5
bash /tmp/pgt/reset.sh >/dev/null 2>&1; psql -h /tmp/pgt -p 5499 -U postgres -d t -q -v ON_ERROR_STOP=1 -f /tmp/uitest/seed.sql >/dev/null
cd /tmp/uitest && (node server.js > server.log 2>&1 &) && sleep 1
timeout 600 node /tmp/uitest/receb_nf.test.js
# câmera: vídeo simulado com um EAN-13 (precisa de: pip install python-barcode; npm i @zxing/library@0.21.3 em /tmp/uitest)
if [ ! -f /tmp/uitest/ean.y4m ]; then (cd /tmp/uitest && python3 -c "
import barcode;from barcode.writer import ImageWriter;from PIL import Image
barcode.get('ean13','789123400001',writer=ImageWriter()).save('ean',options={'module_width':0.5,'module_height':18,'quiet_zone':8,'font_size':12})
im=Image.open('ean.png').convert('RGB');bg=Image.new('RGB',(1280,720),(235,235,235));im.thumbnail((900,500));bg.paste(im,((1280-im.width)//2,(720-im.height)//2));bg.save('ean_frame.png')" && ffmpeg -loglevel error -y -loop 1 -i ean_frame.png -t 3 -r 10 -pix_fmt yuv420p ean.y4m); fi
pkill -f "node server.js" 2>/dev/null; sleep 0.5
bash /tmp/pgt/reset.sh >/dev/null 2>&1; psql -h /tmp/pgt -p 5499 -U postgres -d t -q -v ON_ERROR_STOP=1 -f /tmp/uitest/seed.sql >/dev/null
cd /tmp/uitest && (node server.js > server.log 2>&1 &) && sleep 1
cp /home/claude/flgestao/tests/fixtures/foto_codigo.jpg /home/claude/flgestao/tests/fixtures/sem_codigo.jpg /tmp/uitest/ 2>/dev/null
timeout 400 node /tmp/uitest/camera.test.js
# FL Adega: estoque separado
pkill -f "node server.js" 2>/dev/null; sleep 0.5
bash /tmp/pgt/reset.sh >/dev/null 2>&1; psql -h /tmp/pgt -p 5499 -U postgres -d t -q -v ON_ERROR_STOP=1 -f /tmp/uitest/seed.sql >/dev/null
cd /tmp/uitest && (node server.js > server.log 2>&1 &) && sleep 1
timeout 600 node /tmp/uitest/adega.test.js
# Painel geral
pkill -f "node server.js" 2>/dev/null; sleep 0.5
bash /tmp/pgt/reset.sh >/dev/null 2>&1; psql -h /tmp/pgt -p 5499 -U postgres -d t -q -v ON_ERROR_STOP=1 -f /tmp/uitest/seed.sql >/dev/null
cd /tmp/uitest && (node server.js > server.log 2>&1 &) && sleep 1
timeout 300 node /tmp/uitest/painel.test.js
# Relatório diário
pkill -f "node server.js" 2>/dev/null; sleep 0.5
bash /tmp/pgt/reset.sh >/dev/null 2>&1; psql -h /tmp/pgt -p 5499 -U postgres -d t -q -v ON_ERROR_STOP=1 -f /tmp/uitest/seed.sql >/dev/null
cd /tmp/uitest && (node server.js > server.log 2>&1 &) && sleep 1
timeout 300 node /tmp/uitest/relatorio.test.js
# Relatórios automáticos (WhatsApp)
pkill -f "node server.js" 2>/dev/null; sleep 0.5
bash /tmp/pgt/reset.sh >/dev/null 2>&1; psql -h /tmp/pgt -p 5499 -U postgres -d t -q -v ON_ERROR_STOP=1 -f /tmp/uitest/seed.sql >/dev/null
cd /tmp/uitest && (node server.js > server.log 2>&1 &) && sleep 1
timeout 300 node /tmp/uitest/automacao.test.js
