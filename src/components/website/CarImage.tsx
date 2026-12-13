import React, { useState } from 'react';
import { CarFront } from 'lucide-react';

/**
 * Photo de véhicule du site public avec un repli sobre : sans photo, ou quand
 * l'URL ne répond pas, on affiche une silhouette au lieu de l'icône d'image
 * cassée (dont le texte alternatif recouvrait les badges de la carte) ou d'une
 * photo d'illustration aléatoire qui n'était pas la voiture de l'agence.
 */
export const CarImage: React.FC<{
  src?: string;
  alt: string;
  className?: string;
  iconSize?: number;
  loading?: 'lazy' | 'eager';
}> = ({ src, alt, className = '', iconSize = 34, loading = 'lazy' }) => {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className="w-full h-full flex items-center justify-center"
        style={{ background: 'radial-gradient(circle at 50% 40%, rgba(200, 16, 46, 0.14), rgba(8, 8, 10, 0.9) 70%)' }}
      >
        <CarFront size={iconSize} strokeWidth={1.5} style={{ color: 'rgba(255, 255, 255, 0.35)' }} />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading={loading}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`w-full h-full object-cover ${className}`}
    />
  );
};
