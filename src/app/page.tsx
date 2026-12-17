// The root intentionally lists nothing: campaigns are reached by their own link, and drafts must not be discoverable.
export default function Home() {
  return (
    <main style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', color: '#fff6ff', textAlign: 'center', padding: 24 }}>
      <div>
        <h1 style={{ fontSize: 22, margin: 0 }}>Seasonal Reward Campaign</h1>
        <p style={{ opacity: 0.8 }}>กรุณาเข้าร่วมผ่านลิงก์กิจกรรมที่ได้รับจากช่องทางทางการ</p>
      </div>
    </main>
  );
}
