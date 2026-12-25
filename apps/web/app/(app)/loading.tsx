/** Shown at once while a page loads, so a click always answers straight away. */
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading" className="skel">
      <div className="sk" style={{ width: "38%", height: 28 }} />
      <div className="sk" style={{ width: "62%", height: 14, marginTop: 12 }} />
      <div className="sk" style={{ height: 180, marginTop: 24 }} />
      <div className="sk" style={{ height: 120, marginTop: 14 }} />
    </div>
  );
}
