import { Link } from 'react-router-dom';
import { ArrowLeft, Leaf, Download, ShieldCheck, Smartphone, CheckCircle2 } from 'lucide-react';

/** The signed release APK ships with the website: the file lives in `client/public`,
 *  so Vite copies it to the site root and this path works on every host.
 *  Change this value when the file name changes. */
export const APK_URL = '/freebuff-1.0.0.apk';

/** SHA-256 of the file above, so users can check their download. */
export const APK_SHA256 = 'b07b46ad2c7ba2578768f5b53ea02255da6edc10d00fc255f92cb3b1ab71d4e4';

const STEPS = [
  {
    title: 'Tap the download button',
    text: 'The file freebuff-1.0.0.apk is about 5 MB. Keep the browser open until the download finishes.',
  },
  {
    title: 'Allow installs from this source',
    text: 'Android may ask to allow your browser or file manager to install apps. Open Settings, then turn on “Allow from this source”.',
  },
  {
    title: 'Open the file and tap Install',
    text: 'If Google Play Protect shows a warning, tap “More details” and then “Install anyway”. The warning appears because the file did not come from the Play Store.',
  },
  {
    title: 'Sign in',
    text: 'Open FreeBuff and sign in with your donor, NGO, volunteer or admin account. New users can register in the app.',
  },
];

/** Public page that lets anyone download and install the Android app. */
export default function DownloadApp() {
  return (
    <div className="shell py-10 max-w-3xl">
      <Link to="/" className="btn btn-sm btn-outline no-underline mb-5">
        <ArrowLeft size={15} /> Back to FreeBuff
      </Link>

      <div className="flex items-center gap-3 mb-2">
        <span className="w-11 h-11 rounded-2xl bg-primary text-white flex items-center justify-center">
          <Leaf size={22} />
        </span>
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 m-0">Get the Android app</h1>
          <p className="text-xs text-slate-500 m-0">Version 1.0.0 · Android 8.0 and newer</p>
        </div>
      </div>

      <div className="card p-6 mt-6">
        <div className="flex flex-col sm:flex-row items-center gap-5">
          <span className="w-16 h-16 rounded-2xl bg-emerald-50 text-primary flex items-center justify-center shrink-0">
            <Smartphone size={30} />
          </span>
          <div className="flex-1 text-center sm:text-left">
            <p className="m-0 text-sm text-slate-600">
              Install the FreeBuff app to donate food, accept donations, take delivery work and get
              push notifications on your phone.
            </p>
          </div>
          <a
            href={APK_URL}
            download="freebuff-1.0.0.apk"
            className="btn btn-primary btn-lg no-underline shrink-0 w-full sm:w-auto justify-center"
            rel="noopener noreferrer"
          >
            <Download size={17} /> Download APK
          </a>
        </div>

        <div className="alert alert-info mt-5 flex gap-2">
          <ShieldCheck size={18} className="shrink-0 mt-0.5" />
          <p className="m-0 text-sm">
            The file is signed with the FreeBuff release key. Check that its SHA-256 value matches
            the one below.
          </p>
        </div>

        <p className="m-0 mt-3 text-xs text-slate-500 break-all">
          SHA-256: <code className="text-slate-700">{APK_SHA256}</code>
        </p>
      </div>

      <div className="card p-6 mt-6">
        <h2 className="text-lg font-extrabold text-slate-900 mt-0 mb-4">How to install</h2>
        <ol className="list-none p-0 m-0 space-y-4">
          {STEPS.map((step, index) => (
            <li key={step.title} className="flex gap-3">
              <span className="w-7 h-7 rounded-full bg-primary text-white text-sm font-bold flex items-center justify-center shrink-0">
                {index + 1}
              </span>
              <div>
                <p className="m-0 font-bold text-slate-900 text-sm">{step.title}</p>
                <p className="m-0 text-sm text-slate-600 leading-relaxed">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>

      <div className="card p-6 mt-6">
        <h2 className="text-lg font-extrabold text-slate-900 mt-0 mb-3">App permissions</h2>
        <ul className="list-none p-0 m-0 space-y-2 text-sm text-slate-600">
          {[
            'Internet and network state, to reach the FreeBuff server.',
            'Location, to find nearby pickups. Volunteers share it only while online.',
            'Notifications, for delivery offers and status updates.',
            'Camera, for an optional photo of the donated food.',
          ].map((item) => (
            <li key={item} className="flex gap-2">
              <CheckCircle2 size={16} className="text-primary shrink-0 mt-0.5" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-slate-500 mt-4 mb-0">
          Read the full <Link to="/privacy" className="text-primary-dark">privacy policy</Link>.
        </p>
      </div>

      <div className="card p-6 mt-6">
        <h2 className="text-lg font-extrabold text-slate-900 mt-0 mb-2">No Android phone?</h2>
        <p className="text-sm text-slate-600 m-0">
          Every feature also works in the browser. Use the website on{' '}
          <a href="https://freebuff-roan.vercel.app" className="text-primary-dark">
            freebuff-roan.vercel.app
          </a>{' '}
          on any phone, tablet or computer.
        </p>
      </div>
    </div>
  );
}
