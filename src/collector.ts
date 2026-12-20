import type { Metrics } from './protocol'

export const BEGIN = 'ORCA_RESOURCE_BEGIN_V2'
export const END = 'ORCA_RESOURCE_END_V2'

// The marker strings are split in the command so a terminal's command echo cannot match them.
// Records end in semicolons; PTY line wrapping can be removed without losing record boundaries.
const script = String.raw`
export LC_ALL=C
printf '%s%s\n' 'ORCA_RESOURCE_' 'BEGIN_V2'
cpu1=$(awk '/^cpu / {print $2,$3,$4,$5,$6,$7,$8,$9}' /proc/stat 2>/dev/null)
net1=$(cat /proc/net/dev 2>/dev/null)
time1=$(awk '{print $1}' /proc/uptime 2>/dev/null)
sleep 1
cpu2=$(awk '/^cpu / {print $2,$3,$4,$5,$6,$7,$8,$9}' /proc/stat 2>/dev/null)
net2=$(cat /proc/net/dev 2>/dev/null)
time2=$(awk '{print $1}' /proc/uptime 2>/dev/null)
awk -v a="$cpu1" -v b="$cpu2" 'BEGIN { if(split(a,x)!=8 || split(b,y)!=8) exit; for(i=1;i<=8;i++) d+=y[i]-x[i]; idle=y[4]+y[5]-x[4]-x[5]; if(d>0 && idle>=0 && idle<=d) printf "@C|%.1f;\n",100*(d-idle)/d }'
awk '/^MemTotal:/ {t=$2} /^MemAvailable:/ {a=$2; seen=1} END {if(t>0 && seen && a<=t) printf "@M|%.0f|%.0f;\n", (t-a)*1024,t*1024}' /proc/meminfo 2>/dev/null
df -Pk / 2>/dev/null | awk 'NR==2 && $2+0>0 {printf "@D|%.0f|%.0f;\n",$3*1024,$2*1024}'
ps -eo pid=,comm=,pcpu=,pmem= --sort=-pcpu 2>/dev/null | head -n 5 | awk 'NF>=4 {cmd=$2; for(i=3;i<=NF-2;i++) cmd=cmd "_" $i; gsub(/[^a-zA-Z0-9_.+-]/,"_",cmd); printf "@P|%s|%s|%s|%s;\n",$1,cmd,$(NF-1),$NF}'
awk -v a="$net1" -v b="$net2" -v dt1="$time1" -v dt2="$time2" 'BEGIN {dt=dt2-dt1; if(dt<=0) exit; n=split(a,rows,"\n"); for(i=1;i<=n;i++){gsub(/^ +/,"",rows[i]); k=split(rows[i],pair,":"); if(k!=2) continue; split(pair[2],v," "); rx[pair[1]]=v[1]; tx[pair[1]]=v[9]} n=split(b,rows,"\n"); for(i=1;i<=n;i++){gsub(/^ +/,"",rows[i]); k=split(rows[i],pair,":"); if(k!=2 || !(pair[1] in rx)) continue; split(pair[2],v," "); if(v[1]<rx[pair[1]] || v[9]<tx[pair[1]]) continue; name=pair[1]; gsub(/[^a-zA-Z0-9_.-]/,"_",name); printf "@N|%s|%.0f|%.0f|%.0f|%.0f;\n",name,v[1],v[9],(v[1]-rx[pair[1]])/dt,(v[9]-tx[pair[1]])/dt}}'
printf '%s%s\n' 'ORCA_RESOURCE_' 'END_V2'
`
// A fixed command, independent of the selected project, its name, path or server address.
export const COMMAND = "sh -c '" + script.trim().split("\n").join("; ").replace(/'/g, "'\\''") + "'"

export function completeBody(lines: string[]): string | null {
  const text = lines.map(line => line.replace(/\r/g, '').trim()).join('')
  const start = text.lastIndexOf(BEGIN)
  if (start < 0) return null
  const end = text.indexOf(END, start + BEGIN.length)
  return end < 0 ? null : text.slice(start + BEGIN.length, end)
}

function numbers(fields: string[], count: number): number[] | null {
  if (fields.length !== count || fields.some(value => !/^\d+(\.\d+)?$/.test(value))) return null
  const result = fields.map(Number)
  return result.every(Number.isFinite) ? result : null
}

export function parseMetrics(body: string): Metrics | null {
  const result: Metrics = { cpu: null, memory: null, disk: null, processes: [], network: [], missing: [] }
  for (const record of body.matchAll(/@([CMDPN])\|([^;]*);/g)) {
    const kind = record[1]
    const fields = record[2].split('|')
    if (kind === 'C') {
      const v = numbers(fields, 1)
      if (v && v[0] <= 100) result.cpu = v[0]
    } else if (kind === 'M' || kind === 'D') {
      const v = numbers(fields, 2)
      if (v && v[1] > 0 && v[0] <= v[1]) result[kind === 'M' ? 'memory' : 'disk'] = { used: v[0], total: v[1] }
    } else if (kind === 'P') {
      const v = numbers([fields[0], fields[2], fields[3]], 3)
      if (fields.length === 4 && v && fields[1]) result.processes.push({ pid: v[0], command: fields[1], cpu: v[1], memory: v[2] })
    } else if (kind === 'N') {
      const v = numbers(fields.slice(1), 4)
      if (v && fields[0]) result.network.push({ name: fields[0], received: v[0], sent: v[1], receiveRate: v[2], sendRate: v[3] })
    }
  }
  if (result.cpu === null) result.missing.push('CPU')
  if (!result.memory) result.missing.push('内存')
  if (!result.disk) result.missing.push('磁盘')
  if (!result.processes.length) result.missing.push('进程')
  if (!result.network.length) result.missing.push('网络')
  return result.missing.length === 5 ? null : result
}
