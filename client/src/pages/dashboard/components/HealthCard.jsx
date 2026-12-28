/**
 * The Android app's card in Summary: the last 7 days of steps, heart rate and
 * sleep from Health Connect. HealthSection loads it only inside the app.
 */
import useHealthConnect from "../hooks/useHealthConnect";
import RefreshButton from "./RefreshButton";
import "./HealthCard.css";

/** @typedef {import("../hooks/useHealthConnect.js").HealthType} HealthType */

/** @type {Record<HealthType, { title: string, word: string, format: (value: number) => string }>} */
const COLUMNS = {
  steps: { title: "Steps", word: "steps", format: (value) => value.toLocaleString("en-US") },
  heartRate: {
    title: "Heart rate",
    word: "heart rate",
    format: (value) => `${Math.round(value)} bpm`
  },
  sleep: {
    title: "Sleep",
    word: "sleep",
    format: (minutes) => `${Math.floor(minutes / 60)} h ${minutes % 60} min`
  }
};

/**
 * The card. It holds its own state and takes no props. Sentry's replay skips it.
 */
export default function HealthCard() {
  const { view, busy, connect, refresh, openSettings } = useHealthConnect();
  return (
    <section className="panel summary-card health-card" data-sentry-block="">
      <div className="card-section-head weather-card-header">
        <h2>Health Connect</h2>
        {view.status === "connected" || view.status === "error" ? (
          <RefreshButton what="Health Connect" busy={busy} onClick={refresh} />
        ) : null}
      </div>
      {view.status === "loading" ? <p className="muted">Checking Health Connect...</p> : null}
      {view.status === "unavailable" ? (
        <p className="muted">Health Connect is not available on this phone.</p>
      ) : null}
      {view.status === "unconnected" ? (
        <>
          <p className="muted">
            Shows your steps, heart rate and sleep for the last 7 days. The readings stay on this
            phone.
          </p>
          <button type="button" className="ghost" onClick={connect}>
            Connect
          </button>
          <button type="button" className="ghost" onClick={openSettings}>
            Open Health Connect settings
          </button>
        </>
      ) : null}
      {view.status === "error" ? <p className="muted">Could not read Health Connect.</p> : null}
      {view.status === "connected" ? (
        <>
          <table className="health-table">
            <thead>
              <tr>
                <th scope="col">Day</th>
                {view.granted.map((type) => (
                  <th key={type} scope="col">
                    {COLUMNS[type].title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.days.map((day) => (
                <tr key={day}>
                  <th scope="row">{day}</th>
                  {view.granted.map((type) => {
                    const value = view.readings[type]?.[day];
                    return (
                      <td key={type}>{value === undefined ? "--" : COLUMNS[type].format(value)}</td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {view.failed.map((type) => (
            <p key={type} className="muted">
              Could not read {COLUMNS[type].word}.
            </p>
          ))}
        </>
      ) : null}
    </section>
  );
}
