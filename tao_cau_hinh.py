"""Initial local setup: safe .env + password hash, no plaintext password storage."""
from pathlib import Path
from getpass import getpass
import secrets
import sys
from werkzeug.security import generate_password_hash

root=Path(__file__).resolve().parent
path=root/'.env'
if path.exists():
    lines=path.read_text(encoding='utf-8-sig').splitlines()
else:
    lines=(root/'.env.example').read_text(encoding='utf-8').splitlines()
    print('Da tao cau hinh moi. Nho dien GEMINI_API_KEY vao file .env.')

fields={line.partition('=')[0].strip(): line.partition('=')[2].strip() for line in lines if '=' in line and not line.startswith('#')}

def set_config(key,value):
    global lines
    lines=[line for line in lines if line.partition('=')[0].strip()!=key]
    lines.append(key+'='+value)

if not fields.get('FLASK_SECRET_KEY') or len(fields['FLASK_SECRET_KEY'])<32:
    set_config('FLASK_SECRET_KEY',secrets.token_hex(32))
    print('Da tao khoa phien quan tri an toan.')

changing='--change-password' in sys.argv
if changing or not fields.get('ADMIN_PASSWORD_HASH'):
    print('Thiet lap mat khau quan tri (it nhat 10 ky tu, nen co chu/so/ky tu dac biet).')
    for _ in range(3):
        first=getpass('Mat khau moi: ')
        second=getpass('Nhap lai mat khau: ')
        if first!=second: print('Khong khop. Thu lai.');continue
        if len(first)<10: print('Mat khau phai co it nhat 10 ky tu.');continue
        set_config('ADMIN_PASSWORD_HASH',generate_password_hash(first))
        print('Da luu ma bam mat khau (khong luu mat khau goc).')
        break
    else:
        print('Chua tao duoc mat khau. Thoat ma khong ghi cau hinh.');sys.exit(1)
else:
    print('Mat khau quan tri da duoc thiet lap. Dung --change-password de doi.')

# The legacy ADMIN_TOKEN is no longer needed.
lines=[line for line in lines if line.partition('=')[0].strip()!='ADMIN_TOKEN']
path.write_text('\n'.join(lines)+'\n',encoding='utf-8')
print('Cau hinh:',path)
