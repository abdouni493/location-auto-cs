import React, { useState } from 'react';
import { CarFront } from 'lucide-react';

/**
 * Photo de véhicule du back-office avec un repli neutre : sans photo, ou quand
 * l'URL ne répond plus, on montre une silhouette aux couleurs du thème plutôt
 * qu'une icône d'image cassée (dont le texte alternatif débordait sur les
 * badges) ou qu'une photo d'illustration aléatoire qui n'était pas la voiture.
 *
 * `className` dimensionne le cadre (ex. « h-14 w-20 rounded-lg ») : il
 * s'applique aussi bien à l'image qu'au repli.
 */
export const CarPicture: React.FC<{
  src?: string | null;
  alt: string;
  className?: string;
  grayscale?: boolean;
  iconSize?: number;
}> = ({ src, alt, className = '', grayscale = false, iconSize = 28 }) => {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || failedSrc === src) {
    return (
      <div role="img" aria-label={alt} className={`flex items-center justify-center bg-saas-bg text-saas-text-muted ${className}`}>
        <CarFront size={iconSize} strokeWidth={1.5} className="opacity-50" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailedSrc(src)}
      referrerPolicy="no-referrer"
      className={`object-cover ${grayscale ? 'grayscale' : ''} ${className}`}
    />
  );
};
