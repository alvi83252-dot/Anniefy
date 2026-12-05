import { Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout';
import { HomePage } from './pages/Home';
import { DiscoverPage } from './pages/Discover';
import { SearchPage } from './pages/Search';
import { LibraryPage } from './pages/Library';
import { LikedPage } from './pages/Liked';
import { RecentlyPlayedPage } from './pages/RecentlyPlayed';
import { AlbumsPage, ArtistsPage } from './pages/Collections';
import { PlaylistPage } from './pages/PlaylistPage';
import { AlbumPage } from './pages/AlbumPage';
import { ArtistPage } from './pages/ArtistPage';
import { SettingsPage } from './pages/Settings';
import { AuthPage } from './pages/Auth';
import { ImportPage } from './pages/ImportPage';
import { DjPage } from './pages/DjPage';
import { JamPage } from './pages/JamPage';
import { AdminPage } from './pages/Admin';
import { SubmitPage } from './pages/Submit';
import { SourcesPage } from './pages/Sources';
import { CallbackPage, NotFoundPage } from './pages/Misc';

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<HomePage />} />
        <Route path="discover" element={<DiscoverPage />} />
        <Route path="search" element={<SearchPage />} />
        <Route path="library" element={<LibraryPage />} />
        <Route path="liked" element={<LikedPage />} />
        <Route path="recent" element={<RecentlyPlayedPage />} />
        <Route path="albums" element={<AlbumsPage />} />
        <Route path="artists" element={<ArtistsPage />} />
        <Route path="playlist/:id" element={<PlaylistPage />} />
        <Route path="album/:id" element={<AlbumPage />} />
        <Route path="artist/:id" element={<ArtistPage />} />
        <Route path="sources" element={<SourcesPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="login" element={<AuthPage />} />
        <Route path="signup" element={<AuthPage />} />
        <Route path="import" element={<ImportPage />} />
        <Route path="dj" element={<DjPage />} />
        <Route path="jam" element={<JamPage />} />
        <Route path="jam/:code" element={<JamPage />} />
        <Route path="callback" element={<CallbackPage />} />
        <Route path="admin" element={<AdminPage />} />
        <Route path="submit" element={<SubmitPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
