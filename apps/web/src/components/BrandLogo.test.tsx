import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { BrandLogo } from './BrandLogo';
import { SafeMarkdown } from './SafeMarkdown';

describe('ClientSphere Web UI Components', () => {
  it('renders ClientSphere brand logo', () => {
    render(<BrandLogo />);
    expect(screen.getByText(/Client/i)).toBeInTheDocument();
    expect(screen.getByText(/Revenue & AI CRM/i)).toBeInTheDocument();
  });

  it('safely renders markdown without executing HTML tags', () => {
    render(<SafeMarkdown content={'### Verified CRM Facts\n- **Deal**: Acme <script>alert(1)</script>'} />);
    expect(screen.getByText('Verified CRM Facts')).toBeInTheDocument();
    expect(screen.getByText('Deal')).toBeInTheDocument();
    expect(document.querySelector('script')).toBeNull();
  });
});
