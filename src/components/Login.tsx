import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  Mail, Lock, UserIcon, Eye, EyeOff, Globe, LogIn, ShieldPlus, ArrowLeft, AlertCircle,
} from 'lucide-react';
import { Language, User } from '../types';
import { TRANSLATIONS } from '../constants';
import { DatabaseService } from '../services/DatabaseService';
import { AuthService, authErrorMessage } from '../services/AuthService';
import { BrandMark } from './BrandMark';
import { DEFAULT_AGENCY_NAME } from '../utils/branding';
import {
  Button, Field, Notice, easeEnter, springSoft, staggerContainer, staggerItem,
} from './ui';

interface LoginProps {
  lang: Language;
  // now emit full user object once authenticated
  onLogin: (user: User) => void;
}

interface AgencyBranding {
  logo: string;
  navbarLogo: string;
  name: string;
}

export const Login: React.FC<LoginProps> = ({ lang, onLogin }) => {
  const t = TRANSLATIONS[lang];
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [isSigningUp, setIsSigningUp] = useState(false);
  // null while the database has not answered yet: the button stays hidden.
  const [adminExists, setAdminExists] = useState<boolean | null>(null);
  const [setupError, setSetupError] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [agencyBranding, setAgencyBranding] = useState<AgencyBranding>({
    logo: '',
    navbarLogo: '',
    name: DEFAULT_AGENCY_NAME
  });

  useEffect(() => {
    // The "Create admin account" button is driven ONLY by the database:
    // it shows while no admin exists and disappears for good once one does.
    const checkAdmin = async () => {
      const { exists, error } = await AuthService.adminExists();
      if (exists === null) {
        console.warn('[Login] admin_exists failed:', error);
        setSetupError(authErrorMessage(error, lang));
        setAdminExists(true); // unknown → keep the button hidden
        return;
      }
      setSetupError('');
      setAdminExists(exists);
    };

    const loadAgencyBranding = async () => {
      try {
        const settings = await DatabaseService.getWebsiteSettings();
        if (settings) {
          setAgencyBranding({
            logo: settings.logo || '',
            navbarLogo: settings.navbar_logo || '',
            name: settings.name || DEFAULT_AGENCY_NAME
          });
        }
      } catch (err) {
        console.warn('Error loading agency branding:', err);
      }
    };

    checkAdmin();
    loadAgencyBranding();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setErrorMessage('');
    setIsSubmitting(true);

    try {
      // ── Create the first admin (button visible only while no admin exists)
      if (isSigningUp) {
        if (!name.trim() || !username.trim() || !email.trim() || !password) {
          setErrorMessage(lang === 'fr'
            ? 'Veuillez remplir le nom, le nom d\'utilisateur, l\'email et le mot de passe.'
            : 'يرجى إدخال الاسم واسم المستخدم والبريد الإلكتروني وكلمة المرور.');
          return;
        }
        if (!email.includes('@')) {
          setErrorMessage(authErrorMessage('INVALID_EMAIL', lang));
          return;
        }
        if (password.length < 6) {
          setErrorMessage(authErrorMessage('PASSWORD_TOO_SHORT', lang));
          return;
        }

        const admin = await AuthService.createFirstAdmin({ email, password, fullName: name, username });

        // The admin now exists: the creation button is gone for good.
        setAdminExists(true);
        setIsSigningUp(false);
        setEmail('');
        setPassword('');
        setUsername('');
        setName('');
        onLogin(admin);
        return;
      }

      // ── Login (admin and workers): email or username + password
      const credential = email.trim();
      if (!credential || !password) {
        setErrorMessage(lang === 'fr'
          ? 'Veuillez entrer vos identifiants.'
          : 'الرجاء إدخال بيانات الدخول.');
        return;
      }

      const loggedUser = await AuthService.signIn(credential, password);
      setEmail('');
      setPassword('');
      onLogin(loggedUser);
    } catch (error: any) {
      console.warn('[Login] failed:', error?.message);
      const msg = error?.message || '';
      // An admin created meanwhile (another browser): hide the button.
      if (msg.includes('ADMIN_ALREADY_EXISTS')) {
        setAdminExists(true);
        setIsSigningUp(false);
      }
      setErrorMessage(authErrorMessage(msg, lang));
    } finally {
      setIsSubmitting(false);
    }
  };

  /** Champ à icône : l'icône est décorative, le padding est logique (ps-*),
      donc l'arabe ne la fait pas chevaucher le texte comme avant. */
  const iconField = (
    Icon: typeof Mail,
    props: React.InputHTMLAttributes<HTMLInputElement>,
    trailing?: React.ReactNode,
  ) => (
    <span className="ds-input-wrap">
      <Icon size={17} className="ds-input-icon" />
      <input
        {...props}
        className={`ds-input ds-input-lead ${trailing ? 'ds-input-trail' : ''}`}
      />
      {trailing}
    </span>
  );

  return (
    <div className="ds-auth">
      <motion.div
        variants={staggerContainer}
        initial="hidden"
        animate="visible"
        className="ds-auth-card"
      >
        {/* ── Marque ──────────────────────────────────────────────────── */}
        <motion.div variants={staggerItem} className="text-center">
          {(agencyBranding.navbarLogo || agencyBranding.logo) && (
            <motion.div
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 0.1, ...springSoft }}
              className="flex justify-center mb-4"
            >
              <BrandMark
                logo={agencyBranding.navbarLogo}
                fallbackLogo={agencyBranding.logo}
                name={agencyBranding.name}
                size={76}
                className="drop-shadow-lg"
              />
            </motion.div>
          )}
          <h1 className="ds-auth-title">
            {agencyBranding.name.split(' ').slice(0, 3).join(' ')}
          </h1>
          {/* Le sous-titre ne clignote plus en boucle : une interface qui
              respire en permanence finit par être le seul mouvement qu'on
              voit, et on ne regarde plus le formulaire. */}
          <p className="ds-auth-sub">{isSigningUp ? t.signup : t.login}</p>
        </motion.div>

        {/* ── Formulaire ──────────────────────────────────────────────── */}
        <motion.form variants={staggerItem} className="mt-7 space-y-4" onSubmit={handleSubmit}>
          <AnimatePresence initial={false} mode="popLayout">
            {isSigningUp && (
              <motion.div
                key="signup-fields"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.28, ease: easeEnter }}
                className="space-y-4 overflow-hidden"
              >
                <Field label={lang === 'fr' ? 'Nom complet' : 'الاسم الكامل'}>
                  {iconField(UserIcon, {
                    type: 'text',
                    value: name,
                    onChange: (e) => setName(e.target.value),
                    placeholder: 'Jean Dupont',
                    autoComplete: 'name',
                  })}
                </Field>

                <Field label={t.username}>
                  {iconField(UserIcon, {
                    type: 'text',
                    value: username,
                    onChange: (e) => setUsername(e.target.value),
                    placeholder: 'admin',
                    autoComplete: 'username',
                  })}
                </Field>
              </motion.div>
            )}
          </AnimatePresence>

          <Field
            label={
              isSigningUp
                ? t.email
                : lang === 'fr'
                ? "Email ou nom d'utilisateur"
                : 'البريد الإلكتروني أو اسم المستخدم'
            }
          >
            {iconField(Mail, {
              type: 'text',
              value: email,
              onChange: (e) => setEmail(e.target.value),
              placeholder: isSigningUp ? 'admin@autofutur.com' : 'john.doe ou john@email.com',
              autoComplete: isSigningUp ? 'email' : 'username',
            })}
          </Field>

          <Field label={t.password}>
            {iconField(
              Lock,
              {
                type: showPassword ? 'text' : 'password',
                value: password,
                onChange: (e) => setPassword(e.target.value),
                placeholder: '••••••••',
                autoComplete: isSigningUp ? 'new-password' : 'current-password',
              },
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="ds-input-action"
                aria-label={
                  showPassword
                    ? lang === 'fr' ? 'Masquer le mot de passe' : 'إخفاء كلمة المرور'
                    : lang === 'fr' ? 'Afficher le mot de passe' : 'إظهار كلمة المرور'
                }
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>,
            )}
          </Field>

          <AnimatePresence mode="popLayout">
            {errorMessage && (
              <Notice key={errorMessage} tone="error" icon={AlertCircle}>
                {errorMessage}
              </Notice>
            )}
          </AnimatePresence>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            block
            icon={isSigningUp ? ShieldPlus : LogIn}
            loading={isSubmitting}
          >
            {isSigningUp ? t.signup : t.login}
          </Button>
        </motion.form>

        {/* ── Actions secondaires ─────────────────────────────────────── */}
        <motion.div variants={staggerItem} className="mt-6 space-y-3">
          <p className="ds-auth-sep">{lang === 'fr' ? 'ou' : 'أو'}</p>

          <Button variant="outline" block icon={Globe} onClick={() => navigate('/website')}>
            {lang === 'fr' ? 'Voir le site web' : 'مشاهدة الموقع الإلكتروني'}
          </Button>

          {/* Base non initialisée : on le dit au lieu d'un bouton qui échouerait. */}
          {setupError && !isSigningUp && (
            <Notice tone="error" icon={AlertCircle}>{setupError}</Notice>
          )}

          {/* Création du compte admin — visible uniquement tant qu'aucun admin
              n'existe en base ; disparaît dès que le compte est créé. */}
          {adminExists === false && !isSigningUp && (
            <div className="space-y-1.5 text-center">
              <Button
                variant="secondary"
                block
                icon={ShieldPlus}
                onClick={() => {
                  setErrorMessage('');
                  setIsSigningUp(true);
                }}
              >
                {lang === 'fr' ? 'Créer un compte administrateur' : 'إنشاء حساب مدير'}
              </Button>
              <p className="ds-field-hint">
                {lang === 'fr' ? '(première connexion uniquement)' : '(لأول اتصال فقط)'}
              </p>
            </div>
          )}

          {isSigningUp && (
            <Button
              variant="ghost"
              block
              icon={ArrowLeft}
              onClick={() => {
                setErrorMessage('');
                setIsSigningUp(false);
              }}
            >
              {lang === 'fr' ? 'Retour à la connexion' : 'العودة إلى تسجيل الدخول'}
            </Button>
          )}
        </motion.div>
      </motion.div>
    </div>
  );
};
