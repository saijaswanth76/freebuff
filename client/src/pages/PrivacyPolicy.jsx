import { Link } from 'react-router-dom';
import { ArrowLeft, Leaf, ShieldCheck } from 'lucide-react';

const Section = ({ title, children }) => (
  <section className="mb-7">
    <h2 className="text-lg font-extrabold text-slate-900 mt-0 mb-2">{title}</h2>
    <div className="text-sm text-slate-600 leading-relaxed space-y-2">{children}</div>
  </section>
);

/** Public privacy policy used by the website and the Google Play listing. */
export default function PrivacyPolicy() {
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
          <h1 className="text-2xl font-extrabold text-slate-900 m-0">Privacy Policy</h1>
          <p className="text-xs text-slate-500 m-0">Last updated: 12 December 2026</p>
        </div>
      </div>

      <div className="alert alert-info mt-5 flex gap-2">
        <ShieldCheck size={18} className="shrink-0 mt-0.5" />
        <p className="m-0 text-sm">
          FreeBuff connects food donors, restaurants, NGOs and volunteers. We collect only the
          information needed to arrange food donations, assign deliveries and keep every user safe.
        </p>
      </div>

      <div className="card p-6 mt-6">
        <Section title="1. Who we are">
          <p>
            FreeBuff is a community food donation and distribution platform. The service is available
            on the web at freebuff-roan.vercel.app and in the FreeBuff Android application
            (package <strong>com.freebuff.app</strong>). The data controller is the FreeBuff project
            team. Contact us at <strong>support@foodshare.community</strong>.
          </p>
        </Section>

        <Section title="2. Information we collect">
          <p><strong>Account information:</strong> name, email address, phone number, role (admin, donor, restaurant donor, NGO or volunteer), city, address and password hash.</p>
          <p><strong>Organisation details:</strong> NGO name, registration information, verification documents and contact person. Restaurant donors can add restaurant details to their donor account.</p>
          <p><strong>Donation and delivery information:</strong> food type, quantity, pickup and delivery addresses, contact details, photos, timestamps, assignment status and delivery history.</p>
          <p><strong>Location information:</strong> GPS coordinates for volunteers who go online, NGO base locations and donor pickup points. Volunteers share location only while they are online or completing a delivery.</p>
          <p><strong>Device and notification data:</strong> Firebase Cloud Messaging token, device platform, app version, IP address, error logs and security events.</p>
          <p><strong>Camera and photos:</strong> a food photo is sent only when the user chooses to take or upload one.</p>
        </Section>

        <Section title="3. Why we use it">
          <ul className="list-disc pl-5 space-y-1 m-0">
            <li>Create accounts, sign users in and show the correct role dashboard.</li>
            <li>List food donations and let NGOs accept them.</li>
            <li>Find nearby verified volunteers, send 20-second delivery offers and show live delivery progress.</li>
            <li>Send in-app, Socket.IO and Firebase push notifications about offers, pickups and deliveries.</li>
            <li>Verify volunteers and NGOs, prevent fraud and protect the service.</li>
            <li>Provide support and meet legal or accounting duties.</li>
          </ul>
        </Section>

        <Section title="4. Location and background tracking">
          <p>
            A volunteer must grant location permission before going online. While the volunteer is
            online, Android can continue sending location updates in the background. Android shows a
            permanent notification while this happens. The volunteer can stop tracking at any time by
            tapping <strong>Go offline</strong> in the app or by using Android settings.
          </p>
          <p>
            Live location is visible to the assigned NGO, the donor for that delivery and platform
            administrators. Other volunteers cannot see it. GPS history is kept for a short support
            period and is then removed automatically.
          </p>
        </Section>

        <Section title="5. Sharing">
          <p>We do not sell personal data. We share only what is needed:</p>
          <ul className="list-disc pl-5 space-y-1 m-0">
            <li>Donors and NGOs see the contact details needed to complete a donation.</li>
            <li>The assigned volunteer sees pickup and delivery details for that assignment.</li>
            <li>Google Maps provides maps and route calculations when a Maps key is configured.</li>
            <li>Firebase Cloud Messaging delivers Android push notifications.</li>
            <li>MongoDB Atlas, Render and Vercel host the database, API and website.</li>
            <li>Authorities receive data only when the law requires it.</li>
          </ul>
        </Section>

        <Section title="6. Retention and deletion">
          <p>
            Account, donation and delivery records are kept while the account is active and for as
            long as needed for safety, dispute handling and legal records. Short-lived GPS history is
            deleted automatically after its retention period.
          </p>
          <p>
            To delete an account, send a request from the registered email address to
            <strong> support@foodshare.community</strong> with the subject “Delete my FreeBuff account”.
            We verify ownership and delete or anonymise the account within 30 days, except records we
            must keep by law. Some completed delivery records may be kept without direct identifiers.
          </p>
        </Section>

        <Section title="7. Security">
          <p>
            The app uses HTTPS, JWT sessions, role checks on the server, atomic assignment operations,
            rate limits and input validation. Tokens are stored in the app-private storage area and are
            cleared on logout. No method is completely secure, so report a concern to
            support@foodshare.community.
          </p>
        </Section>

        <Section title="8. Android permissions">
          <ul className="list-disc pl-5 space-y-1 m-0">
            <li><strong>Internet and network state:</strong> connect to the FreeBuff API and show offline status.</li>
            <li><strong>Fine and coarse location:</strong> find nearby volunteer work and show pickup distance.</li>
            <li><strong>Background location and foreground service:</strong> keep a delivery visible while the app is in the background. Used only while a volunteer is online.</li>
            <li><strong>Notifications:</strong> send delivery offers and status updates.</li>
            <li><strong>Camera:</strong> take an optional food photo for a donation.</li>
          </ul>
          <p>FreeBuff does not request contacts, SMS, call logs, microphone or broad storage access.</p>
        </Section>

        <Section title="9. Children">
          <p>
            FreeBuff is not directed to children under 13. Users under the age of majority must use the
            service with permission from a parent or guardian. We remove accounts that we learn belong
            to children under 13.
          </p>
        </Section>

        <Section title="10. Changes and contact">
          <p>
            We may update this policy when the app changes. The new date appears at the top of this
            page. Questions or requests: <strong>support@foodshare.community</strong>.
          </p>
        </Section>
      </div>
    </div>
  );
}
