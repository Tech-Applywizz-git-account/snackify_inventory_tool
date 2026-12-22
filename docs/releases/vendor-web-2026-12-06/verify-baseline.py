#!/usr/bin/env python3
"""Read-only package/archive/live-input verification. No DB, network or git writes."""
import argparse,hashlib,json,sys,tarfile
from pathlib import Path
folder=Path(__file__).resolve().parent
parser=argparse.ArgumentParser();parser.add_argument('--archive-only',action='store_true');parser.add_argument('--root',type=Path,default=folder.parents[2]);args=parser.parse_args()
root=args.root.resolve();errors=[]
def digest(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def safe(path):
 p=Path(path)
 if p.is_absolute() or '..' in p.parts:raise ValueError('Unsafe manifest path')
 return p
try:
 for line in (folder/'package.sha256').read_text().splitlines():
  expected,name=line.split('  ',1);path=folder/safe(name)
  if not path.is_file() or digest(path)!=expected:errors.append('Package mismatch: '+name)
 manifest=json.loads((folder/'baseline.json').read_text());files={f['path']:f for f in manifest['files']}
 with tarfile.open(folder/'source-baseline.tar.gz','r:gz') as archive:
  members=archive.getmembers();seen=set()
  for m in members:
   safe(m.name)
   if not m.isfile() or m.name not in files or m.name in seen:raise ValueError('Unexpected archive member: '+m.name)
   seen.add(m.name);f=files[m.name];data=archive.extractfile(m).read()
   if hashlib.sha256(data).hexdigest()!=f['sha256'] or len(data)!=f['bytes'] or m.mode!=f['mode']:errors.append('Archive mismatch: '+m.name)
  if seen!=set(files):errors.append('Archive member set differs from manifest')
 if not args.archive_only:
  def excluded(p):return any(p.as_posix()==v or p.as_posix().startswith(v+'/') for v in manifest['capture'].get('excluded_prefixes',[])) or any(x in manifest['capture']['excluded_components'] for x in p.parts) or p.name.startswith('.env') or p.suffix in ('.log','.pyc')
  current=set()
  for directory in manifest['capture']['directories']:
   for p in (root/safe(directory)).rglob('*'):
    if p.is_file() and not excluded(p.relative_to(root)):current.add(p.relative_to(root).as_posix())
  current.update(name for name in manifest['capture']['individual_files'] if (root/safe(name)).is_file())
  if current!=set(files):errors.append('Live file set changed: added='+str(sorted(current-set(files)))+' missing='+str(sorted(set(files)-current)))
  for name,f in files.items():
   p=root/safe(name)
   if p.is_symlink() or not p.is_file() or digest(p)!=f['sha256']:errors.append('Live input drift: '+name)
 if errors:
  print('\n'.join(errors));sys.exit(1)
 print(json.dumps({'baseline_id':manifest['baseline_id'],'archive_files_verified':len(files),'package':'PASS','archive':'PASS','live_inputs':'SKIPPED' if args.archive_only else 'PASS','production_state':'NOT_CHECKED_NOT_APPLIED'}))
except Exception as e:
 print('Verification failed:',str(e));sys.exit(1)
