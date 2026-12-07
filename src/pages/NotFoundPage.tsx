import React from 'react';
import { Compass, Home } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

export const NotFoundPage: React.FC<{
  title?: string;
  description?: string;
}> = ({
  title = 'Page not found',
  description = 'The route or trip workspace you requested could not be found.',
}) => {
  const navigate = useNavigate();

  return (
    <div className="min-h-[60vh] flex items-center justify-center py-8 animate-fade-in">
      <Card className="w-full max-w-md p-8 text-center space-y-4">
        <div className="inline-flex items-center justify-center h-12 w-12 rounded-2xl bg-[#EDF2FF] text-[#3B5BDB] font-display font-extrabold text-lg mx-auto">
          404
        </div>
        <div className="space-y-1.5">
          <h2 className="text-xl font-extrabold text-[#0F172A] tracking-tight">
            {title}
          </h2>
          <p className="text-sm text-[#64748B] leading-relaxed">
            {description}
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-2">
          <Button variant="primary" onClick={() => navigate('/')}>
            <Home className="h-4 w-4" />
            Go to Dashboard
          </Button>
          <Button variant="secondary" onClick={() => navigate('/trips')}>
            <Compass className="h-4 w-4 text-[#3B5BDB]" />
            My Trips
          </Button>
        </div>
      </Card>
    </div>
  );
};
