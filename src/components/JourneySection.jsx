// src/components/JourneySection.jsx
import React, { useState } from 'react';

const JourneySection = ({ steps = [] }) => {
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  if (!steps.length) return null;
  const currentJourney = steps[activeStepIndex] || steps[0];

  return (
    <section className="journey-section">
      <div className="journey-wrapper">
        <h2 className="section-heading">Interactive Telemedicine Journey</h2>
        <p className="section-subheading">
          Sigue paso a paso cómo fluye tu atención médica en tiempo real conectando el cliente React con nuestra API REST.
        </p>
        <div className="journey-grid">
          <div className="journey-steps-col">
            {steps.map((item, idx) => (
              <div key={item.id} className={`journey-step-btn ${activeStepIndex === idx ? 'active' : ''}`} onClick={() => setActiveStepIndex(idx)}>
                <div className="step-radio"><span className="radio-inner"></span></div>
                <div className="step-text"><span className="step-label">{item.step}</span><h4>{item.title}</h4></div>
              </div>
            ))}
          </div>
          <div className="journey-detail-panel">
            <div className="journey-kpi-card">
              <div className="kpi-icon"><i className="fas fa-bolt"></i></div>
              <div><span className="kpi-label">{currentJourney.metricTitle}</span><h4>{currentJourney.metricText}</h4></div>
            </div>
            <span className="journey-inline-badge"><i className="fas fa-plus-square"></i> {currentJourney.badge}</span>
            <div className="journey-body-split">
              <div className="journey-text-col">
                <h3>{currentJourney.heading}</h3>
                <p>{currentJourney.description}</p>
                <ul className="journey-bullets">
                  {currentJourney.bullets.map((b, i) => (<li key={i}><i className="fas fa-check"></i><span>{b}</span></li>))}
                </ul>
              </div>
              <div className="clinical-monitor">
                <div className="monitor-top">
                  <div className="window-dots"><span className="dot red"></span><span className="dot yellow"></span><span className="dot green"></span></div>
                  <span className="monitor-title">MONITOREO TELECONSULTA</span>
                </div>
                <div className="monitor-doc-pill">
                  <div className="monitor-doc-icon"><i className="fas fa-user-md"></i></div>
                  <div><h5>{currentJourney.monitorDoctor}</h5><span>{currentJourney.monitorSpec}</span></div>
                </div>
                <div className="monitor-status-tag">{currentJourney.monitorStatus}</div>
                <div className="monitor-ecg">
                  <svg viewBox="0 0 200 40" className="ecg-svg">
                    <polyline fill="none" stroke="#109b83" strokeWidth="2.5" points="0,20 40,20 50,10 60,32 70,4 80,36 90,15 100,20 200,20" />
                  </svg>
                </div>
                <div className="monitor-vitals">
                  <div className="vital-box"><span>RITMO CARD.</span><strong className="vital-red">{currentJourney.hr}</strong></div>
                  <div className="vital-box"><span>TEMPERATURA</span><strong className="vital-white">{currentJourney.temp}</strong></div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default JourneySection;