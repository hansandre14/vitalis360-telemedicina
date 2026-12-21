// src/components/DoctorCard.jsx
import React from 'react';

const DoctorCard = ({ doctor, onBook }) => {
  const handleCardClick = () => {
    if (typeof onBook === 'function') {
      onBook(doctor);
    }
  };

  return (
    <div className="premium-doctor-card">
      <div className="card-header-flex">
        <div className="doc-avatar">
          <img src={doctor.avatar} alt={doctor.name} />
        </div>
        <div className="doc-info-header">
          <h3>{doctor.name}</h3>
          <span className="doc-specialty">{doctor.specialty}</span>
        </div>
      </div>

      <div className="card-divider"></div>

      <ul className="doc-features">
        <li>
          <i className="fas fa-check"></i>
          <span>{doctor.experience} garantizada.</span>
        </li>
        <li>
          <i className="fas fa-check"></i>
          <span><strong>Horario:</strong> {doctor.availability}</span>
        </li>
        <li>
          <i className="fas fa-check"></i>
          <span>
            Agendamiento ágil con verificación real (S/ {Number(doctor.price || 60).toFixed(2)}).
          </span>
        </li>
      </ul>

      <button 
        type="button"
        className="btn-card-action"
        onClick={handleCardClick}
      >
        <span>Agendar ahora</span>
        <i className="fas fa-arrow-right"></i>
      </button>
    </div>
  );
};

export default DoctorCard;