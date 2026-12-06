import { jsPDF } from 'jspdf';

export interface AttendanceSessionItem {
  joinedAt: string;
  leftAt: string | null;
  durationSeconds: number;
}

export interface AttendanceRecord {
  userId: string;
  displayName: string;
  email: string;
  role: string;
  liveStatus: 'PRESENT' | 'LEFT' | 'WAITING' | 'REMOVED' | 'ABSENT';
  firstJoinedAt: string | null;
  leftAt: string | null;
  durationSeconds: number;
  durationFormatted: string;
  joinCount: number;
  sessions: AttendanceSessionItem[];
}

export interface AttendanceReportPayload {
  meeting: {
    id: string;
    code: string;
    title: string;
    status: string;
    startedAt: string | null;
    endedAt: string | null;
  };
  capturedAt: string;
  summary: {
    totalTracked: number;
    totalAttended: number;
    currentlyPresent: number;
    leftCount: number;
    waitingCount: number;
  };
  records: AttendanceRecord[];
}

export function formatAttendanceTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function csvCell(val: unknown): string {
  const s = String(val ?? '').replace(/"/g, '""');
  return `"${s}"`;
}

export function downloadAttendanceCsv(report: AttendanceReportPayload) {
  const header = [
    'Name',
    'Email',
    'Role',
    'Status',
    'Joined At',
    'Left At',
    'Duration',
    'Sessions',
  ];

  const rows = report.records.map((r) => [
    r.displayName,
    r.email,
    r.role,
    r.liveStatus === 'PRESENT' ? 'Present (Live)' : r.liveStatus,
    r.firstJoinedAt ? new Date(r.firstJoinedAt).toLocaleString() : 'Not Joined',
    r.liveStatus === 'PRESENT'
      ? 'Still in meeting'
      : r.leftAt
      ? new Date(r.leftAt).toLocaleString()
      : '—',
    r.durationFormatted,
    r.sessions
      .map(
        (s, idx) =>
          `#${idx + 1}: ${formatAttendanceTime(s.joinedAt)} -> ${
            s.leftAt ? formatAttendanceTime(s.leftAt) : 'Live'
          }`
      )
      .join(' | '),
  ]);

  const meta = [
    ['NEXORA Live Attendance Report', report.meeting.title],
    ['Meeting Code', report.meeting.code],
    ['Meeting Status', report.meeting.status],
    ['Snapshot Captured At', new Date(report.capturedAt).toLocaleString()],
    ['Currently Present', report.summary.currentlyPresent],
    ['Total Attended', report.summary.totalAttended],
    ['Left', report.summary.leftCount],
    [],
  ];

  const csvLines = [...meta, header, ...rows].map((row) => row.map(csvCell).join(','));
  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date(report.capturedAt).toISOString().slice(0, 16).replace(/[:T]/g, '-');
  link.href = url;
  link.download = `Attendance_${report.meeting.code}_${stamp}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export function downloadAttendancePdf(report: AttendanceReportPayload) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 36;

  // Forest Emerald Header Banner
  doc.setFillColor(9, 43, 27);
  doc.rect(0, 0, pageW, 96, 'F');
  doc.setTextColor(217, 244, 90);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('NEXORA — LIVE ATTENDANCE REPORT', margin, 36);

  doc.setTextColor(245, 248, 242);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text(`Meeting: ${report.meeting.title} (${report.meeting.code})`, margin, 58);
  doc.setFontSize(9.5);
  doc.setTextColor(183, 205, 187);
  doc.text(
    `Status: ${report.meeting.status}   |   Snapshot: ${new Date(report.capturedAt).toLocaleString()}`,
    margin,
    76
  );

  // Summary Stats Bar
  let y = 118;
  const stats = [
    { label: 'Currently Present', value: String(report.summary.currentlyPresent) },
    { label: 'Total Attended', value: String(report.summary.totalAttended) },
    { label: 'Left Meeting', value: String(report.summary.leftCount) },
    { label: 'Waiting', value: String(report.summary.waitingCount) },
  ];
  const boxW = (pageW - margin * 2 - 24) / 4;
  stats.forEach((st, i) => {
    const bx = margin + i * (boxW + 8);
    doc.setFillColor(232, 242, 234);
    doc.roundedRect(bx, y, boxW, 44, 6, 6, 'F');
    doc.setTextColor(16, 69, 44);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text(st.value, bx + 10, y + 22);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(70, 95, 82);
    doc.text(st.label, bx + 10, y + 36);
  });

  // Table Header
  y += 66;
  const cols = [
    { label: '#', x: margin, w: 22 },
    { label: 'Participant', x: margin + 22, w: 120 },
    { label: 'Email', x: margin + 142, w: 128 },
    { label: 'Status', x: margin + 270, w: 62 },
    { label: 'Joined', x: margin + 332, w: 64 },
    { label: 'Left', x: margin + 396, w: 64 },
    { label: 'Duration', x: margin + 460, w: 63 },
  ];

  const drawTableHeader = (topY: number) => {
    doc.setFillColor(16, 69, 44);
    doc.rect(margin, topY, pageW - margin * 2, 24, 'F');
    doc.setTextColor(245, 248, 242);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    cols.forEach((c) => doc.text(c.label, c.x + 4, topY + 15));
  };

  drawTableHeader(y);
  y += 24;

  report.records.forEach((r, idx) => {
    if (y > pageH - 60) {
      doc.addPage();
      y = 40;
      drawTableHeader(y);
      y += 24;
    }

    if (idx % 2 === 0) {
      doc.setFillColor(246, 250, 247);
      doc.rect(margin, y, pageW - margin * 2, 22, 'F');
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(17, 24, 39);

    const statusText =
      r.liveStatus === 'PRESENT'
        ? 'Present'
        : r.liveStatus === 'LEFT'
        ? 'Left'
        : r.liveStatus === 'WAITING'
        ? 'Waiting'
        : r.liveStatus;

    const leftText =
      r.liveStatus === 'PRESENT' ? 'Live Now' : formatAttendanceTime(r.leftAt);

    doc.text(String(idx + 1), cols[0]!.x + 4, y + 14);
    doc.text(r.displayName.slice(0, 22), cols[1]!.x + 4, y + 14);
    doc.text(r.email.slice(0, 24), cols[2]!.x + 4, y + 14);
    doc.text(statusText, cols[3]!.x + 4, y + 14);
    doc.text(formatAttendanceTime(r.firstJoinedAt), cols[4]!.x + 4, y + 14);
    doc.text(leftText, cols[5]!.x + 4, y + 14);
    doc.text(r.durationFormatted, cols[6]!.x + 4, y + 14);
    y += 22;
  });

  if (report.records.length === 0) {
    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    doc.text('No attendance records captured yet.', margin + 8, y + 22);
  }

  const stamp = new Date(report.capturedAt).toISOString().slice(0, 16).replace(/[:T]/g, '-');
  doc.save(`Attendance_${report.meeting.code}_${stamp}.pdf`);
}
